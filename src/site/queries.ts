// 站点数据查询层
import type { Env } from '../types.ts';
import { all, one } from '../lib/db.ts';
import { todayLocal } from '../lib/scheduler.ts';

export interface LeaderboardItem {
  full_name: string; url: string; verdict: string; heat: number; summary_80: string; tested_at: string;
}

export async function getLeaderboard(env: Env, period: 'day' | 'week'): Promise<{ generated_at: string; items: LeaderboardItem[] }> {
  const since = new Date(Date.now() - (period === 'day' ? 1 : 7) * 86400_000).toISOString();
  const rows = await all<any>(env, `
    SELECT r.full_name, r.url, cd.verdict, cd.heat, c.bundle, cd.updated_at
    FROM candidate cd
    JOIN repo r ON r.id = cd.repo_id
    LEFT JOIN content c ON c.candidate_id = cd.id
    WHERE cd.updated_at >= ? AND cd.verdict IS NOT NULL AND c.status IN ('ready_to_publish','published')
    ORDER BY cd.heat DESC LIMIT 50`, since);
  return {
    generated_at: new Date().toISOString(),
    items: rows.map(r => ({
      full_name: r.full_name, url: r.url, verdict: r.verdict ?? 'unknown',
      heat: Math.round(r.heat ?? 0),
      summary_80: safeJson(r.bundle)?.summary_80 ?? '',
      tested_at: r.updated_at,
    })),
  };
}

export interface RepoPageData {
  repo: { full_name: string; url: string; language: string; stars: number; description: string; topics: string[] };
  verdict: string; summary_80: string; tested_at: string;
  build_seconds: number | null; run_seconds: number | null; files_scanned: number;
  online_checks: Array<{ name: string; status: string; detail: string }>;
  issues: string[]; claims: any[]; faq: any[]; article_markdown: string;
  evidence: Array<{ id: string; kind: string; sha256: string; uri: string }>;
  evidence_ids: string[]; titles_site: string;
}

export async function getRepoPageData(env: Env, fullName: string): Promise<RepoPageData | null> {
  const c = await one<any>(env, `
    SELECT c.bundle, c.status, cd.verdict, cd.updated_at, s.stars, r.full_name, r.url, r.language, r.description, r.topics
    FROM repo r
    JOIN candidate cd ON cd.repo_id = r.id
    LEFT JOIN content c ON c.candidate_id = cd.id
    LEFT JOIN repo_snapshot s ON s.repo_id = r.id AND s.ts = (SELECT MAX(ts) FROM repo_snapshot WHERE repo_id = r.id)
    WHERE r.full_name = ? AND c.id IS NOT NULL
    ORDER BY c.updated_at DESC LIMIT 1`, fullName);
  if (!c) return null;
  const bundle = JSON.parse(c.bundle);
  const evRows = await all<any>(env, `
    SELECT e.id, e.kind, e.sha256, e.uri FROM evidence e
    JOIN lab_run lr ON lr.id = e.lab_run_id
    JOIN candidate cd ON cd.id = lr.candidate_id
    JOIN repo r ON r.id = cd.repo_id
    WHERE r.full_name = ?`, fullName);
  const labRow = await one<any>(env, `
    SELECT build_seconds, run_seconds FROM lab_run lr
    JOIN candidate cd ON cd.id = lr.candidate_id
    JOIN repo r ON r.id = cd.repo_id
    WHERE r.full_name = ? ORDER BY lr.started_at DESC LIMIT 1`, fullName);
  const runLogText = await one<any>(env, `SELECT e.meta FROM evidence e JOIN lab_run lr ON lr.id = e.lab_run_id JOIN candidate cd ON cd.id = lr.candidate_id JOIN repo r ON r.id = cd.repo_id WHERE r.full_name = ? AND e.kind = 'online_check'`, fullName);
  let online: any[] = [];
  if (runLogText?.meta) {
    try {
      const parsed = JSON.parse(runLogText.meta);
      online = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.checks) ? parsed.checks : []);
    } catch { online = []; }
  }
  return {
    repo: {
      full_name: bundle.repo.full_name, url: bundle.repo.url, language: bundle.repo.language,
      stars: bundle.repo.stars_at_test, description: safeJson(c.topics) ? JSON.parse(c.topics).join(',') : bundle.repo.full_name, topics: [],
    },
    verdict: bundle.verdict,
    summary_80: bundle.summary_80,
    tested_at: c.updated_at,
    build_seconds: labRow?.build_seconds ?? null,
    run_seconds: labRow?.run_seconds ?? null,
    files_scanned: bundle.claims?.find((x: any) => x.field === 'files_scanned') ? Number(/(\d+)/.exec(bundle.claims.find((x: any) => x.field === 'files_scanned').text)?.[1] ?? 0) : 0,
    online_checks: online ?? [],
    issues: [],
    claims: bundle.claims,
    faq: bundle.article.faq,
    article_markdown: bundle.article.markdown,
    evidence: evRows.map(e => ({ id: e.id, kind: e.kind, sha256: e.sha256, uri: e.uri })),
    evidence_ids: bundle.evidence_ids,
    titles_site: bundle.titles.site,
  };
}

export async function getCollectionsData(env: Env): Promise<{ slugs: string[]; items: any[] }> {
  const rows = await all<any>(env, `SELECT DISTINCT slug FROM collection_item`);
  const slugs = rows.map(r => r.slug);
  const items = await all<any>(env, `SELECT slug, rank, c.bundle FROM collection_item ci JOIN content c ON c.id = ci.content_id ORDER BY ci.slug, ci.rank`);
  return { slugs, items: items.map(i => ({ slug: i.slug, rank: i.rank, bundle: JSON.parse(i.bundle) })) };
}

function safeJson(s: any): any {
  if (s == null) return null;
  try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; }
}
