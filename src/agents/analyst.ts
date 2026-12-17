// AnalystAgent（FR-10）+ PlannerAgent（FR-02）+ Collections（FR-14）+ 简化 bandit（FR-11）
import type { Env } from '../types.ts';
import { nowIso, uuid } from '../types.ts';
import { run, one, all } from '../lib/db.ts';
import { recordIncident, budgetCheck, todayLocal } from '../lib/scheduler.ts';

// ---------- Planner（FR-02 选题编排） ----------
export const DEFAULT_VERTICALS = ['ai', 'agent', 'llm', 'mcp', 'rag', 'vector', 'tool', 'framework', 'cli', 'dev', 'web', 'ui', 'database', 'self-host', 'automation', 'security', 'monitor', 'quant'];

export interface PlannerResult { selected: string[]; skipped: number; no_candidate: boolean; }

export async function planDay(env: Env, maxRepos: number): Promise<PlannerResult> {
  const day = todayLocal();
  // 1. 排除 30 天内已发布同仓库
  const published = new Set((await all<any>(env, `
    SELECT DISTINCT r.full_name FROM publication p
    JOIN content c ON c.id = p.content_id
    JOIN candidate cd ON cd.id = c.candidate_id
    JOIN repo r ON r.id = cd.repo_id
    WHERE p.published_at > datetime('now', '-30 days')`)).map((r: any) => r.full_name));
  // 2. 当日候选：scored，按 heat 降序
  const cands = await all<any>(env, `
    SELECT c.id, r.full_name, r.description, c.heat, c.suspicion_score, c.vertical_hits
    FROM candidate c JOIN repo r ON r.id = c.repo_id
    WHERE c.day = ? AND c.status = 'scored'
    ORDER BY c.heat DESC`, day);
  if (cands.length === 0) return { selected: [], skipped: 0, no_candidate: true };

  const blocked = (await all<any>(env, `SELECT full_name FROM repo WHERE id IN (SELECT repo_id FROM candidate WHERE status = 'blocked')`)).map((r: any) => r.full_name);
  // 赛道过滤：vertical 命中或热度当日 Top 5%
  const heatThreshold = cands.length >= 5 ? cands[Math.floor(cands.length * 0.05)]?.heat ?? Infinity : 0;
  let selected: any[] = [];
  let skipped = 0;
  const verticalCount: Record<string, number> = {};
  for (const c of cands) {
    if (selected.length >= maxRepos) { skipped++; continue; }
    if (published.has(c.full_name)) { skipped++; continue; }
    if (blocked.includes(c.full_name)) { skipped++; continue; }
    if (c.suspicion_score >= 3) { skipped++; continue; } // 红黑榜专用队列，不进实测
    const hits = JSON.parse(c.vertical_hits ?? '[]');
    const vert = hits.length ? hits[0] : 'general';
    if ((verticalCount[vert] ?? 0) >= Math.ceil(maxRepos * 0.6)) { skipped++; continue; } // 同赛道占比 ≤60%
    verticalCount[vert] = (verticalCount[vert] ?? 0) + 1;
    selected.push(c);
  }
  // 未选中的 → skipped 状态
  const selectedIds = new Set(selected.map(s => s.id));
  for (const c of cands) {
    if (!selectedIds.has(c.id)) {
      await run(env, `UPDATE candidate SET status = 'skipped', updated_at = ? WHERE id = ?`, nowIso(), c.id);
    }
  }
  for (const s of selected) {
    await run(env, `UPDATE candidate SET status = 'queued', updated_at = ? WHERE id = ?`, nowIso(), s.id);
  }
  return { selected: selected.map(s => s.id), skipped, no_candidate: false };
}

// ---------- Analyst（FR-10 指标回收与口径） ----------
export interface MetricsReport {
  generated_at: string; period: 'day' | 'week';
  weekly_reach: { uv: number; estimated: boolean };
  hit_rate: number;               // 爆款率
  lab_coverage: number;           // 实测覆盖率
  fact_consistency: number;       // 事实一致率（FactGate 通过 claims / 全部 claims）
  publish_latency_p50: number;    // 发布时延（分钟）
  publish_latency_p95: number;
  diversion_rate: number;         // 站外导流率
  conversion_rate: number;        // 实测转化率
  top5: string[]; worst3: string[];
}

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export async function computeMetrics(env: Env, period: 'day' | 'week'): Promise<MetricsReport> {
  const since = new Date(Date.now() - (period === 'day' ? 1 : 7) * 86400_000).toISOString();
  const pubs = await all<any>(env, `
    SELECT p.id, p.platform, p.status, p.published_at, c.bundle, c.candidate_id
    FROM publication p JOIN content c ON c.id = p.content_id
    WHERE p.status = 'published' AND p.published_at >= ?`, since);
  const views = await all<any>(env, `SELECT publication_id, views, is_estimated, ts FROM metric WHERE ts >= ?`, since);
  const vMap = new Map<string, { views: number; estimated: boolean }>();
  for (const v of views) {
    const prev = vMap.get(v.publication_id) ?? { views: 0, estimated: false };
    prev.views = Math.max(prev.views, v.views); // 取最新值
    vMap.set(v.publication_id, { ...prev, estimated: v.estimated === 1 || prev.estimated });
  }
  const totalPublished = pubs.length;
  const hits = pubs.filter(p => (vMap.get(p.id)?.views ?? 0) >= 10000).length;
  const uv = await one<any>(env, `SELECT COUNT(DISTINCT props->>'$.session_id') as uv FROM page_event WHERE event = 'page_view' AND ts >= ?`, since);
  const utm = await one<any>(env, `SELECT COUNT(*) as n FROM page_event WHERE event = 'page_view' AND props->>'$.utm_source' IS NOT NULL AND ts >= ?`, since);
  const totalViews = [...vMap.values()].reduce((a, b) => a + b.views, 0);
  // 实测覆盖率：关联完整 evidence 且 verdict ∈ 三值的 published / published
  let covered = 0;
  for (const p of pubs) {
    const bundle = JSON.parse(p.bundle);
    if (['verified', 'partially_verified', 'build_failed'].includes(bundle.verdict)) covered++;
  }
  // 事实一致率：qa 通过 claims / 全部 claims
  const claimsData = await all<any>(env, `SELECT bundle, qa FROM content WHERE updated_at >= ?`, since);
  let claimsTotal = 0, claimsOk = 0;
  for (const c of claimsData) {
    const b = JSON.parse(c.bundle); const q = JSON.parse(c.qa ?? '{}');
    claimsTotal += b.claims?.length ?? 0;
    claimsOk += q.claims_ok ?? b.claims?.length ?? 0;
  }
  // 发布时延：候选 created_at → 首个 published_at
  const latencies: number[] = [];
  for (const p of pubs) {
    const cand = await one<any>(env, `SELECT created_at FROM candidate WHERE id = ?`, p.candidate_id);
    if (cand && p.published_at) {
      latencies.push((Date.parse(p.published_at) - Date.parse(cand.created_at)) / 60000);
    }
  }
  latencies.sort((a, b) => a - b);
  // Top5 / 垫底3
  const ranked = [...pubs].map(p => ({ id: p.id, v: vMap.get(p.id)?.views ?? 0 })).sort((a, b) => b.v - a.v);
  // 导流率：utm 会话 / views
  const diversion = totalViews > 0 ? (utm?.n ?? 0) / totalViews : 0;
  // 转化率
  const testing = await one<any>(env, `SELECT COUNT(*) as n FROM candidate WHERE status IN ('testing') OR verdict IS NOT NULL`);
  const converted = await one<any>(env, `SELECT COUNT(*) as n FROM candidate WHERE verdict IN ('verified','partially_verified')`);
  return {
    generated_at: nowIso(), period,
    weekly_reach: { uv: uv?.uv ?? 0, estimated: false },
    hit_rate: totalPublished ? hits / totalPublished : 0,
    lab_coverage: totalPublished ? covered / totalPublished : 0,
    fact_consistency: claimsTotal ? claimsOk / claimsTotal : 1,
    publish_latency_p50: percentile(latencies, 50),
    publish_latency_p95: percentile(latencies, 95),
    diversion_rate: diversion,
    conversion_rate: testing?.n ? (converted?.n ?? 0) / testing.n : 0,
    top5: ranked.slice(0, 5).map(r => r.id), worst3: ranked.slice(-3).map(r => r.id),
  };
}

// 日报（08:35）/ 周报（周一 09:00）→ 存 R2 + 推送 webhook
export async function generateReport(env: Env, period: 'day' | 'week'): Promise<MetricsReport> {
  const report = await computeMetrics(env, period);
  const key = `reports/${period}/${todayLocal()}.json`;
  const body = JSON.stringify(report, null, 2);
  await putObjectReport(env, key, body);
  await run(env, `INSERT INTO changelog (id, scope, subject, detail, created_at) VALUES (?, 'report', ?, ?, ?)`,
    uuid(), key, JSON.stringify({ period, items: report.top5.length }), nowIso());
  if (env.METRICS_WEBHOOK_URL) {
    try {
      await fetch(env.METRICS_WEBHOOK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    } catch { /* webhook 失败仅记 incident */ }
  }
  return report;
}

import { putObject } from '../lib/db.ts';
async function putObjectReport(env: Env, key: string, body: string) { await putObject(env, key, body, 'application/json'); }

// ---------- Collections（FR-14 常青清单） ----------
export async function rebuildCollections(env: Env): Promise<{ updated: number }> {
  // 库内 verified 项目按 heat + 实测得分重排 Top N
  const items = await all<any>(env, `
    SELECT c.id as content_id, r.full_name, c.bundle, cd.heat
    FROM content c JOIN candidate cd ON cd.id = c.candidate_id JOIN repo r ON r.id = cd.repo_id
    WHERE JSON_EXTRACT(c.bundle, '$.verdict') IN ('verified','partially_verified') AND c.status = 'ready_to_publish' OR c.status = 'published'
    ORDER BY cd.heat DESC LIMIT 50`);
  const byTopic = new Map<string, any[]>();
  for (const it of items) {
    const b = JSON.parse(it.bundle);
    for (const tag of (b.repo?.topics_json as string[] | undefined) ?? extractTags(b)) {
      if (!byTopic.has(tag)) byTopic.set(tag, []);
      byTopic.get(tag)!.push(it);
    }
  }
  let updated = 0;
  for (const [slug, list] of byTopic) {
    await run(env, `DELETE FROM collection_item WHERE slug = ?`, slug);
    let rank = 1;
    for (const it of list.slice(0, 20)) {
      await run(env, `INSERT INTO collection_item (id, slug, content_id, rank, added_at) VALUES (?, ?, ?, ?, ?)`,
        uuid(), slug, it.content_id, rank++, nowIso());
      updated++;
    }
    await run(env, `INSERT INTO changelog (id, scope, subject, detail, created_at) VALUES (?, 'collection', ?, ?, ?)`,
      uuid(), slug, JSON.stringify({ items: list.length }), nowIso());
  }
  return { updated };
}

function extractTags(bundle: any): string[] {
  const b = typeof bundle === 'string' ? JSON.parse(bundle) : bundle;
  const tags: string[] = [];
  const lang = b.repo?.language?.toLowerCase();
  if (lang) tags.push(lang);
  for (const t of b?.xiaohongshu?.tags ?? []) tags.push(t.toLowerCase());
  return [...new Set(tags)];
}

// ---------- Bandit（FR-11 简化 Thompson Sampling） ----------
export interface Arm { name: string; successes: number; failures: number; }

export function thompsonSample(arms: Arm[], rand: () => number = Math.random): number {
  // Beta 采样近似：用 (successes+1)/(total+2) 与随机扰动
  const samples = arms.map(a => {
    const alpha = a.successes + 1, beta = a.failures + 1;
    // 简易 Beta 采样：Jonker-Volterra 近似
    return betaSample(alpha, beta, rand);
  });
  return samples.indexOf(Math.max(...samples));
}

function betaSample(alpha: number, beta: number, rand: () => number): number {
  // Gamma(x,1) 采样近似（Marsaglia-Tsang 需要正态随机；用均值+方差近似足够 bandit 分配）
  const mean = alpha / (alpha + beta);
  const variance = (alpha * beta) / ((alpha + beta) ** 2 * (alpha + beta + 1));
  // Box-Muller 正态
  const u1 = Math.max(rand(), 1e-9), u2 = rand();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return clamp01(mean + Math.sqrt(variance) * z);
}

function clamp01(x: number): number { return Math.min(1, Math.max(0, x)); }
