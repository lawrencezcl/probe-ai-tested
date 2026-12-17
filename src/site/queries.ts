// 站点数据查询层 v2：榜单 / 分类 / 统计 / 大屏
import type { Env } from '../types.ts';
import { all, one } from '../lib/db.ts';

export interface LeaderboardItem {
  full_name: string; url: string; verdict: string; heat: number; summary_80: string; tested_at: string;
  language: string; stars: number; description: string; rank?: number;
}

// 榜单：支持 period（day/week/month/all）× language × verdict 筛选，含名次
export async function getLeaderboard(env: Env, period: 'day' | 'week' | 'month' | 'all' = 'week', language?: string, verdict?: string): Promise<{ generated_at: string; items: LeaderboardItem[]; total: number }> {
  const days = period === 'day' ? 1 : period === 'week' ? 7 : period === 'month' ? 30 : 9999;
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const conds = [`cd.updated_at >= ?`, `cd.verdict IS NOT NULL`, `c.status IN ('ready_to_publish','published')`];
  const params: any[] = [since];
  if (language && language !== 'all') { conds.push(`LOWER(r.language) = LOWER(?)`); params.push(language); }
  if (verdict && verdict !== 'all') { conds.push(`cd.verdict = ?`); params.push(verdict); }
  const rows = await all<any>(env, `
    SELECT r.full_name, r.url, r.description, r.language, cd.verdict, cd.heat, c.bundle, cd.updated_at, s.stars
    FROM candidate cd
    JOIN repo r ON r.id = cd.repo_id
    LEFT JOIN content c ON c.candidate_id = cd.id
    LEFT JOIN repo_snapshot s ON s.repo_id = r.id AND s.ts = (SELECT MAX(ts) FROM repo_snapshot WHERE repo_id = r.id)
    WHERE ${conds.join(' AND ')}
    ORDER BY cd.heat DESC LIMIT 100`, ...params);
  const items = rows.map((r, i) => ({
    full_name: r.full_name, url: r.url, verdict: r.verdict ?? 'unknown',
    heat: Math.round(r.heat ?? 0),
    summary_80: safeJson(r.bundle)?.summary_80 ?? '',
    tested_at: r.updated_at,
    language: r.language ?? 'unknown',
    stars: r.stars ?? safeJson(r.bundle)?.repo?.stars_at_test ?? 0,
    description: r.description ?? '',
    rank: i + 1,
  }));
  return { generated_at: new Date().toISOString(), items, total: items.length };
}

// 分类：按语言聚合（带已发布数）
export async function getLanguageFacets(env: Env): Promise<Array<{ language: string; count: number }>> {
  const rows = await all<any>(env, `
    SELECT r.language, COUNT(*) as count
    FROM candidate cd
    JOIN repo r ON r.id = cd.repo_id
    JOIN content c ON c.candidate_id = cd.id
    WHERE cd.verdict IS NOT NULL AND c.status IN ('ready_to_publish','published')
    GROUP BY r.language ORDER BY count DESC`);
  return rows.map(r => ({ language: r.language ?? 'unknown', count: r.count }));
}

// 主题分类：从 bundle topics/标签聚合
export async function getTopicFacets(env: Env): Promise<Array<{ topic: string; count: number }>> {
  const rows = await all<any>(env, `
    SELECT r.topics, c.bundle FROM candidate cd
    JOIN repo r ON r.id = cd.repo_id
    JOIN content c ON c.candidate_id = cd.id
    WHERE cd.verdict IS NOT NULL AND c.status IN ('ready_to_publish','published')`);
  const counter = new Map<string, number>();
  for (const r of rows) {
    const topics: string[] = safeJson(r.topics) ?? [];
    const bundle = safeJson(r.bundle);
    const lang = bundle?.repo?.language;
    for (const t of [...topics, ...(lang ? [lang] : [])]) {
      const k = String(t).toLowerCase().trim();
      if (k && k.length < 20) counter.set(k, (counter.get(k) ?? 0) + 1);
    }
  }
  return [...counter.entries()].map(([topic, count]) => ({ topic, count })).sort((a, b) => b.count - a.count).slice(0, 24);
}

// 全站统计（首页头部 + 大屏）
export interface SiteStats {
  repos_total: number; published: number; blocked: number; untestable: number;
  evidence_total: number; languages: number; last_generated: string;
  verdicts: Array<{ verdict: string; count: number }>;
}

export async function getSiteStats(env: Env): Promise<SiteStats> {
  const total = await one<any>(env, `SELECT COUNT(*) as n FROM repo`);
  const published = await one<any>(env, `SELECT COUNT(*) as n FROM candidate WHERE status IN ('published','ready_to_publish')`);
  const blocked = await one<any>(env, `SELECT COUNT(*) as n FROM candidate WHERE status = 'blocked'`);
  const untestable = await one<any>(env, `SELECT COUNT(*) as n FROM candidate WHERE verdict = 'untestable'`);
  const evidence = await one<any>(env, `SELECT COUNT(*) as n FROM evidence`);
  const langs = await one<any>(env, `SELECT COUNT(DISTINCT language) as n FROM repo WHERE language IS NOT NULL`);
  const verdicts = await all<any>(env, `SELECT verdict, COUNT(*) as count FROM candidate WHERE verdict IS NOT NULL GROUP BY verdict ORDER BY count DESC`);
  const last = await one<any>(env, `SELECT updated_at FROM candidate WHERE verdict IS NOT NULL ORDER BY updated_at DESC LIMIT 1`);
  return {
    repos_total: total?.n ?? 0,
    published: published?.n ?? 0,
    blocked: blocked?.n ?? 0,
    untestable: untestable?.n ?? 0,
    evidence_total: evidence?.n ?? 0,
    languages: langs?.n ?? 0,
    last_generated: last?.updated_at ?? new Date().toISOString(),
    verdicts: verdicts.map(v => ({ verdict: v.verdict, count: v.count })),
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
      stars: bundle.repo.stars_at_test, description: c.description ?? bundle.repo.full_name,
      topics: safeJson(c.topics) ?? [],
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

// 分类页数据：某语言/主题下的榜单
export async function getCollectionDetail(env: Env, slug: string): Promise<{ slug: string; title: string; kind: 'language' | 'topic'; items: LeaderboardItem[] } | null> {
  // slug 形如 lang:rust / topic:ai
  const [kind, ...rest] = slug.split(':');
  const value = rest.join(':');
  if (kind === 'lang') {
    const lb = await getLeaderboard(env, 'all', value);
    return { slug, title: `${value} 项目实测榜`, kind: 'language', items: lb.items };
  }
  if (kind === 'topic') {
    // topic 匹配 bundle 标签
    const rows = await all<any>(env, `
      SELECT r.full_name, r.url, r.description, r.language, cd.verdict, cd.heat, c.bundle, cd.updated_at
      FROM candidate cd
      JOIN repo r ON r.id = cd.repo_id
      JOIN content c ON c.candidate_id = cd.id
      WHERE cd.verdict IS NOT NULL AND c.status IN ('ready_to_publish','published')
      ORDER BY cd.heat DESC LIMIT 200`);
    const items = rows
      .map(r => ({ ...r, bundle: safeJson(r.bundle) }))
      .filter(r => {
        const topics = (safeJson(r.topics ?? '[]') ?? []);
        const tags = (r.bundle?.xiaohongshu?.tags ?? []).map((t: string) => t.toLowerCase());
        const lang = (r.bundle?.repo?.language ?? '').toLowerCase();
        return topics.includes(value) || tags.includes(value) || lang === value;
      })
      .slice(0, 50);
    return { slug, title: `${value} 主题实测榜`, kind: 'topic', items: items.map((r, i) => ({
      full_name: r.full_name, url: r.url, verdict: r.verdict, heat: Math.round(r.heat ?? 0),
      summary_80: r.bundle?.summary_80 ?? '', tested_at: r.updated_at, language: r.language, stars: r.bundle?.repo?.stars_at_test ?? 0, description: r.description, rank: i + 1,
    })) };
  }
  return null;
}

// 大屏数据（/admin）
export interface DashboardData {
  stats: SiteStats;
  funnel: Array<{ stage: string; count: number }>;
  languages: Array<{ language: string; count: number }>;
  blockedList: Array<{ full_name: string; reasons: string; created_at: string }>;
  queue: Array<{ full_name: string; status: string; heat: number }>;
  incidents: Array<{ kind: string; severity: string; detail: string; created_at: string }>;
  recentPublished: Array<{ full_name: string; verdict: string; url: string; published_at: string }>;
  platformStats: Array<{ platform: string; status: string; count: number }>;
}

export async function getDashboard(env: Env): Promise<DashboardData> {
  const stats = await getSiteStats(env);
  // SQLite 复合 SELECT 有 terms 限制：拆成单条查询
  const stages: Array<[string, string]> = [
    ['发现仓库', `SELECT COUNT(*) as n FROM repo`],
    ['进入候选', `SELECT COUNT(*) as n FROM candidate`],
    ['安全预检通过', `SELECT COUNT(*) as n FROM candidate WHERE status != 'blocked' AND verdict IS NOT NULL`],
    ['完成实测', `SELECT COUNT(*) as n FROM candidate WHERE verdict IN ('verified','partially_verified','static_review','build_failed')`],
    ['过事实门禁', `SELECT COUNT(*) as n FROM content WHERE status IN ('ready_to_publish')`],
    ['已发布', `SELECT COUNT(*) as n FROM publication WHERE status = 'published'`],
  ];
  const funnel: Array<{ stage: string; count: number }> = [];
  for (const [stage, sql] of stages) {
    const r = await one<any>(env, sql);
    funnel.push({ stage, count: r?.n ?? 0 });
  }
  const languages = await getLanguageFacets(env);
  const blockedList = (await all<any>(env, `
    SELECT r.full_name, cd.suspicion_reasons, cd.updated_at FROM candidate cd
    JOIN repo r ON r.id = cd.repo_id
    WHERE cd.status = 'blocked' ORDER BY cd.updated_at DESC LIMIT 20`)).map(r => ({
    full_name: r.full_name, reasons: safeJson(r.suspicion_reasons)?.join(', ') ?? 'safety_rule_hit', created_at: r.updated_at,
  }));
  const queue = (await all<any>(env, `
    SELECT r.full_name, cd.status, cd.heat FROM candidate cd JOIN repo r ON r.id = cd.repo_id
    WHERE cd.status IN ('queued','testing','scored') ORDER BY cd.heat DESC LIMIT 15`)).map(r => ({
    full_name: r.full_name, status: r.status, heat: Math.round(r.heat ?? 0),
  }));
  const incidents = (await all<any>(env, `SELECT kind, severity, detail, created_at FROM incident ORDER BY created_at DESC LIMIT 15`)).map(r => ({
    kind: r.kind, severity: r.severity, detail: r.detail, created_at: r.created_at,
  }));
  const recentPublished = (await all<any>(env, `
    SELECT r.full_name, cd.verdict, p.url, p.published_at FROM publication p
    JOIN content c ON c.id = p.content_id JOIN candidate cd ON cd.id = c.candidate_id JOIN repo r ON r.id = cd.repo_id
    WHERE p.status = 'published' AND p.platform = 'site' ORDER BY p.published_at DESC LIMIT 10`)).map(r => ({
    full_name: r.full_name, verdict: r.verdict, url: r.url, published_at: r.published_at,
  }));
  const platformStats = await all<any>(env, `
    SELECT platform, status, COUNT(*) as count FROM publication GROUP BY platform, status ORDER BY platform`);
  return { stats, funnel, languages, blockedList, queue, incidents, recentPublished, platformStats };
}

// 兼容旧接口
export async function getCollectionsData(env: Env): Promise<{ slugs: string[]; items: any[] }> {
  const langFacets = await getLanguageFacets(env);
  const topicFacets = await getTopicFacets(env);
  const slugs = [
    ...langFacets.map(l => `lang:${l.language.toLowerCase()}`),
    ...topicFacets.map(t => `topic:${t.topic}`),
  ];
  return { slugs, items: [] };
}

function safeJson(s: any): any {
  if (s == null) return null;
  try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; }
}
