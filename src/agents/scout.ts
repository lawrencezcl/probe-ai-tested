// Scout 评分算法（FR-01）：热度 + 24h velocity + 疑似刷星可疑度
import { uuid, nowIso } from '../types.ts';
import { run, one, all } from '../lib/db.ts';
import type { Env } from '../types.ts';

export interface GhRepo {
  full_name: string; html_url: string; description: string; language: string;
  topics?: string[]; license?: { spdx_id: string } | null;
  created_at: string; stargazers_count: number; forks_count: number; open_issues_count: number;
}

export interface ScoreResult {
  heat: number; velocity_24h: number; suspicion_score: number; suspicion_reasons: string[];
}

// 疑似刷星规则（PRD FR-02 / RK-06：只写疑似+规则+数据，不下作弊结论）
const SUSPICION_RULES: Array<{ name: string; test: (c: GhRepo, v: number) => boolean; score: number }> = [
  { name: 'repo_age_lt_3d_stars_gt_500', test: (c) => ageDays(c.created_at) < 3 && c.stargazers_count > 500, score: 3 },
  { name: 'velocity_gt_200_per_day_age_lt_7d', test: (c, v) => v > 200 && ageDays(c.created_at) < 7, score: 3 },
  { name: 'forks_per_star_lt_0_005_and_stars_gt_300', test: (c) => c.stargazers_count > 300 && c.forks_count / Math.max(c.stargazers_count, 1) < 0.005, score: 2 },
  { name: 'open_issues_zero_and_stars_gt_300', test: (c) => c.stargazers_count > 300 && c.open_issues_count === 0, score: 1 },
  { name: 'no_description', test: (c) => !c.description || c.description.trim().length === 0, score: 1 },
];

export function ageDays(created: string): number {
  return (Date.now() - Date.parse(created)) / 86400_000;
}

export function computeScores(cur: GhRepo, prevStars: number | null): ScoreResult {
  const velocity = prevStars == null ? 0 : Math.max(0, cur.stargazers_count - prevStars) / 1; // 近次快照差分
  const age = Math.max(ageDays(cur.created_at), 1);
  const heat =
    cur.stargazers_count * 0.5 +
    velocity * 2 +
    (cur.forks_count * 3) +
    (cur.open_issues_count > 0 ? Math.log(cur.open_issues_count) * 2 : 0) +
    (age < 7 ? 50 - age * 5 : 0) + // 新仓库加成
    (cur.topics?.length ? Math.min(cur.topics.length * 2, 10) : 0);
  const reasons: string[] = [];
  let score = 0;
  for (const r of SUSPICION_RULES) {
    if (r.test(cur, velocity)) { score += r.score; reasons.push(r.name); }
  }
  return { heat, velocity_24h: velocity, suspicion_score: score, suspicion_reasons: reasons };
}

// 写入 repo + snapshot + candidate（幂等：upsert）
export async function ingestRepo(env: Env, cur: GhRepo, source: string): Promise<{ candidate_id: string; isNew: boolean }> {
  const ts = nowIso();
  const repoId = `repo:${cur.full_name}`;
  const prev = await one<{ stars: number }>(env, `SELECT stars FROM repo_snapshot WHERE repo_id = ? ORDER BY ts DESC LIMIT 1`, repoId);
  await run(env, `INSERT INTO repo (id, full_name, url, description, language, topics, license, created_at, first_seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET description = excluded.description, language = excluded.language,
    topics = excluded.topics, license = excluded.license`,
    repoId, cur.full_name, cur.html_url, cur.description ?? '', cur.language ?? 'unknown',
    JSON.stringify(cur.topics ?? []), cur.license?.spdx_id ?? 'unknown', cur.created_at, ts);

  const scored = computeScores(cur, prev?.stars ?? null);
  await run(env, `INSERT INTO repo_snapshot (id, repo_id, ts, stars, forks, open_issues, source)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(repo_id, ts, source) DO NOTHING`,
    uuid(), repoId, ts, cur.stargazers_count, cur.forks_count, cur.open_issues_count, source);

  const day = todayLocal2();
  // 幂等：同仓库同日仅一条 candidate，取最新评分
  const existing = await one<{ id: string }>(env, `SELECT id FROM candidate WHERE repo_id = ? AND day = ?`, repoId, day);
  if (existing) {
    await run(env, `UPDATE candidate SET heat = ?, velocity_24h = ?, suspicion_score = ?, suspicion_reasons = ?, updated_at = ?
      WHERE id = ?`,
      scored.heat, scored.velocity_24h, scored.suspicion_score, JSON.stringify(scored.suspicion_reasons), ts, existing.id);
    return { candidate_id: existing.id, isNew: false };
  }
  const cid = uuid();
  await run(env, `INSERT INTO candidate (id, repo_id, day, heat, velocity_24h, suspicion_score, suspicion_reasons, vertical_hits, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, '[]', 'discovered', ?, ?)`,
    cid, repoId, day, scored.heat, scored.velocity_24h, scored.suspicion_score, JSON.stringify(scored.suspicion_reasons), ts, ts);
  return { candidate_id: cid, isNew: true };
}

function todayLocal2(): string {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', dateStyle: 'short' }).format(new Date()); }
  catch { return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10); }
}

export async function markScored(env: Env): Promise<number> {
  const res = await run(env, `UPDATE candidate SET status = 'scored', updated_at = ? WHERE status = 'discovered'`, nowIso());
  return res.meta.changes ?? 0;
}
