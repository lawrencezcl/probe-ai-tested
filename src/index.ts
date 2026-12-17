// Probe 主入口：Hono 路由 + cron 调度 + API
import { Hono } from 'hono';
import type { Env } from './types.ts';
import { uuid, nowIso, todayShanghai } from './types.ts';
import { one, all, run, sha256, putObject, getObjectText } from './lib/db.ts';
import { acquireLock, releaseLock, recordIncident, budgetCheck, todayLocal } from './lib/scheduler.ts';
import { ingestRepo, markScored, computeScores, type GhRepo } from './agents/scout.ts';
import { runSafety } from './agents/safety.ts';
import { runLab } from './agents/lab.ts';
import { buildBundle, type LabFacts } from './agents/writer.ts';
import { runFactGate, type FactContext } from './agents/factgate.ts';
import { publish, backfill, archiveStaleManual } from './agents/publisher.ts';
import { planDay, generateReport, rebuildCollections } from './agents/analyst.ts';
import { renderSite } from './site/render.ts';
import { getLeaderboard, getRepoPageData, getCollectionsData, getSiteStats, getLanguageFacets, getTopicFacets, getCollectionDetail, getDashboard, getWeeklyReport } from './site/queries.ts';

const app = new Hono<{ Bindings: Env }>();

// ---------- 基础 ----------
app.get('/healthz', async (c) => {
  try {
    await one(c.env, 'SELECT 1');
    return c.json({ ok: true, ts: nowIso() });
  } catch (e: any) {
    return c.json({ ok: false, error: e?.message }, 503);
  }
});

// 埋点收集（10.4）：GET collect 轻量像素 + POST JSON
app.get('/collect.gif', async (c) => {
  const q = c.req.query();
  await trackEvent(c.env, q.event ?? 'page_view', { path: q.path, referrer: q.referrer, utm_source: q.utm_source, content_id: q.content_id, session_id: q.session_id ?? anonId(c.req.header('cookie')) });
  return c.body(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0x00, 0x00, 0xff, 0xff, 0xff, 0x00, 0x00, 0x00, 0x21, 0xf9, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00, 1, 0, 1, 0, 0x02, 0x02, 0x44, 0x01, 0x00, 0x3b]), 200, { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store' });
});

async function trackEvent(env: Env, event: string, props: Record<string, unknown>) {
  await run(env, `INSERT INTO page_event (id, event, props, ts) VALUES (?, ?, ?, ?)`, uuid(), event, JSON.stringify(props), nowIso());
}

function anonId(cookie: string | undefined): string {
  const m = /probe_sid=([a-z0-9]+)/i.exec(cookie ?? '');
  return m ? m[1] : 'anon';
}

// ---------- 站点页面（site_cache 直出 + 查询参数直渲染） ----------
app.get('/', async (c) => {
  const period = (c.req.query('period') as any) ?? 'day';   // v3 默认今日榜（TrendShift 式）
  const verdict = c.req.query('verdict') ?? 'all';
  const q = c.req.query('q');
  // 带筛选参数时动态渲染（不缓存），默认页走缓存
  if (period !== 'day' || verdict !== 'all' || q) {
    let [lb, stats, langFacets, topicFacets] = await Promise.all([
      getLeaderboard(c.env, period, undefined, verdict === 'all' ? undefined : verdict),
      getSiteStats(c.env), getLanguageFacets(c.env), getTopicFacets(c.env),
    ]);
    if (q) {
      const needle = q.toLowerCase();
      lb = { ...lb, items: lb.items.filter(it => it.full_name.toLowerCase().includes(needle) || it.language.toLowerCase().includes(needle) || (it.description ?? '').toLowerCase().includes(needle)) };
    }
    return c.html(await renderSite(c.env, 'home', { lb, stats, langFacets, topicFacets, period, searchQuery: q }));
  }
  return c.html(await cachedPage(c.env, 'home', async () => {
    const [lb, stats, langFacets, topicFacets] = await Promise.all([
      getLeaderboard(c.env, 'day'), getSiteStats(c.env), getLanguageFacets(c.env), getTopicFacets(c.env),
    ]);
    return renderSite(c.env, 'home', { lb, stats, langFacets, topicFacets, period: 'day' });
  }));
});
// 周报页（console.dev 周四节奏）
app.get('/weekly', async (c) => c.html(await cachedPage(c.env, 'weekly', async () => {
  return renderSite(c.env, 'weekly', await getWeeklyReport(c.env) as any);
})));
app.get('/repo/:owner/:name', async (c) => {
  const key = `repo:${c.req.param('owner')}/${c.req.param('name')}`;
  return c.html(await cachedPage(c.env, key, async () => {
    const data = await getRepoPageData(c.env, `${c.req.param('owner')}/${c.req.param('name')}`);
    if (!data) return notFoundPage();
    return renderSite(c.env, 'repo', data as any);
  }));
});
// 分类总览
app.get('/collections', async (c) => c.html(await cachedPage(c.env, 'collections', async () => {
  const [langFacets, topicFacets] = await Promise.all([getLanguageFacets(c.env), getTopicFacets(c.env)]);
  return renderSite(c.env, 'collections', { langFacets, topicFacets });
})));
// 分类详情（lang:xxx / topic:xxx）
app.get('/collections/:slug', async (c) => {
  const slug = c.req.param('slug');
  const detail = await getCollectionDetail(c.env, slug);
  if (!detail) return c.html(notFoundPage(), 404);
  return c.html(await cachedPage(c.env, `collection:${slug}`, async () => {
    const d = await getCollectionDetail(c.env, slug);
    return d ? renderSite(c.env, 'collection', d as any) : notFoundPage();
  }));
});
app.get('/methodology', async (c) => c.html(await cachedPage(c.env, 'methodology', () => renderSite(c.env, 'methodology', {}))));
app.get('/about', async (c) => c.html(await cachedPage(c.env, 'about', () => renderSite(c.env, 'about', {}))));

async function cachedPage(env: Env, key: string, gen: () => Promise<string>): Promise<string> {
  const cached = await one<{ value: string }>(env, `SELECT value FROM site_cache WHERE key = ?`, `page:${key}`);
  if (cached) return cached.value;
  const html = await gen();
  await run(env, `INSERT INTO site_cache (key, value, content_type, generated_at) VALUES (?, ?, 'text/html; charset=utf-8', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, generated_at = excluded.generated_at`,
    `page:${key}`, html, nowIso());
  return html;
}

// RSS / feeds / llms.txt / sitemap / robots
app.get('/rss.xml', async (c) => {
  const x = await cachedXml(c.env, 'rss', async () => renderSite(c.env, 'rss', await getLeaderboard(c.env, 'week') as any));
  return c.body(x, 200, { 'Content-Type': 'application/rss+xml; charset=utf-8' });
});
app.get('/feed.json', async (c) => {
  const x = await cachedXml(c.env, 'feed.json', async () => renderSite(c.env, 'feed.json', await getLeaderboard(c.env, 'week') as any));
  return c.body(x, 200, { 'Content-Type': 'application/json; charset=utf-8' });
});
app.get('/llms.txt', async (c) => {
  const x = await cachedXml(c.env, 'llms.txt', async () => renderSite(c.env, 'llms.txt', await getLeaderboard(c.env, 'week') as any));
  return c.body(x, 200, { 'Content-Type': 'text/plain; charset=utf-8' });
});
app.get('/sitemap.xml', async (c) => {
  const x = await cachedXml(c.env, 'sitemap', async () => renderSite(c.env, 'sitemap', await getLeaderboard(c.env, 'week') as any));
  return c.body(x, 200, { 'Content-Type': 'application/xml; charset=utf-8' });
});
app.get('/robots.txt', async (c) => c.text(`User-agent: *\nAllow: /\nSitemap: ${c.env.SITE_URL}/sitemap.xml\n`));

async function cachedXml(env: Env, key: string, gen: () => Promise<string>): Promise<string> {
  const cached = await one<{ value: string }>(env, `SELECT value FROM site_cache WHERE key = ?`, `xml:${key}`);
  if (cached) return cached.value;
  const out = await gen();
  await run(env, `INSERT INTO site_cache (key, value, content_type, generated_at) VALUES (?, ?, 'text/xml', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, generated_at = excluded.generated_at`,
    `xml:${key}`, out, nowIso());
  return out;
}

// ---------- 公开 API v1（附录 B，只读限流 60/min/IP） ----------
// 限流 middleware 必须先于路由注册
app.use('/api/v1/*', async (c, next) => {
  const ip = c.req.header('cf-connecting-ip') ?? 'local';
  const minute = new Date().toISOString().slice(0, 16);
  const bucket = `ratelimit:${ip}:${minute}`;
  const r = await one<{ value: string }>(c.env, `SELECT value FROM site_cache WHERE key = ?`, bucket);
  const count = r ? Number(r.value) : 0;
  if (count >= 60) return c.json({ error: 'rate_limited' }, 429);
  await run(c.env, `INSERT INTO site_cache (key, value, content_type, generated_at) VALUES (?, ?, 'text/plain', ?)
    ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)`,
    bucket, String(count + 1), nowIso());
  await next();
});

app.get('/api/v1/leaderboard', async (c) => {
  const period = (c.req.query('period') as 'day' | 'week') ?? 'week';
  return c.json(await getLeaderboard(c.env, period));
});
app.get('/api/v1/repos/:owner/:name', async (c) => {
  const data = await getRepoPageData(c.env, `${c.req.param('owner')}/${c.req.param('name')}`);
  if (!data) return c.json({ error: 'not_found' }, 404);
  return c.json(data);
});
app.get('/api/v1/collections', async (c) => c.json(await getCollectionsData(c.env)));
app.get('/api/v1/collections/:slug', async (c) => {
  const all = await getCollectionsData(c.env) as any;
  const item = (all.items ?? []).find((i: any) => i.slug === c.req.param('slug'));
  if (!item) return c.json({ error: 'not_found' }, 404);
  return c.json(item);
});

// ---------- Admin：大屏公开，操作需 Bearer ADMIN_TOKEN（FR-12） ----------
app.get('/admin', async (c) => {
  const d = await getDashboard(c.env);
  return c.html(await renderSite(c.env, 'admin', d));
});

app.use('/admin/*', async (c, next) => {
  // /admin 大屏页本身公开；其余 admin 操作需 token
  if (c.req.path === '/admin') return next();
  const token = c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
  const queryToken = c.req.query('token');
  if ((!token || token !== c.env.ADMIN_TOKEN) && (!queryToken || queryToken !== c.env.ADMIN_TOKEN)) {
    return c.json({ error: 'unauthorized', hint: 'Bearer ADMIN_TOKEN 或 ?token= 参数' }, 401);
  }
  await next();
});

app.get('/admin/metrics', async (c) => {
  const queues = await one<any>(c.env, `SELECT
    (SELECT COUNT(*) FROM candidate WHERE status = 'queued') as queued,
    (SELECT COUNT(*) FROM candidate WHERE status = 'testing') as testing,
    (SELECT COUNT(*) FROM publication WHERE status = 'manual_required') as manual,
    (SELECT COUNT(*) FROM publication WHERE status = 'published') as published`);
  const today = todayLocal();
  const budgetRows = await all<any>(c.env, `SELECT kind, used, cap FROM budget WHERE day = ?`, today);
  const incidents = await all<any>(c.env, `SELECT * FROM incident ORDER BY created_at DESC LIMIT 10`);
  return c.json({ day: today, queues, budget: budgetRows, recent_incidents: incidents });
});

app.get('/admin/kill', async (c) => {
  await run(c.env, `INSERT INTO task_state (key, value, updated_at) VALUES ('kill_switch', '1', ?)
    ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at`, nowIso());
  return c.json({ ok: true, kill_switch: 1 });
});

app.get('/admin/unkill', async (c) => {
  await run(c.env, `INSERT INTO task_state (key, value, updated_at) VALUES ('kill_switch', '0', ?)
    ON CONFLICT(key) DO UPDATE SET value = '0', updated_at = excluded.updated_at`, nowIso());
  return c.json({ ok: true, kill_switch: 0 });
});

// 发布包下载（无凭据手动发布用）
app.get('/packages/:contentId/:platform', async (c) => {
  const body = await getObjectText(c.env, `packages/${c.req.param('contentId')}/${c.req.param('platform')}.json`);
  if (!body) return c.json({ error: 'not_found' }, 404);
  return c.body(body, 200, { 'Content-Type': 'application/json' });
});

// 回填已发布（manual_required → published）
app.post('/api/v1/publications/:id/backfill', async (c) => {
  const { url } = await c.req.json().catch(() => ({ url: '' }));
  const r = await backfill(c.env, c.req.param('id'), url);
  if (!r.ok) return c.json(r, 400);
  return c.json(r);
});

// 管理触发：种子处理全链路（e2e / 首次上线用）
app.post('/admin/run-pipeline', async (c) => {
  const r = await runFullPipeline(c.env);
  return c.json(r);
});

// ---------- Cron ----------
async function scheduled(env: Env, event: ScheduledController) {
  const cron = event.cron;
  if (cron === '7 * * * *') {
    if (await acquireLock(env, 'scout', 3500_000)) { await scoutTick(env); await releaseLock(env, 'scout'); }
  } else if (cron === '0 * * * *') {
    await archiveStaleManual(env);
    // 热点触发：每小时检查高热候选补测，处理完立即重建站点（新内容可见）
    const drained = await drainQueue(env);
    if (drained.processed > 0) await rebuildSite(env);
  } else if (cron === '0 0 * * *') {
    if (await acquireLock(env, 'planner', 3600_000)) { await planDay(env, Number(env.MAX_REPOS_PER_DAY)); await releaseLock(env, 'planner'); }
  } else if (cron === '5 0 * * *') {
    await rebuildSite(env);
  } else if (cron === '35 0 * * *') {
    await generateReport(env, 'day');
  } else if (cron === '0 1 * * 1') {
    await generateReport(env, 'week');
    await rebuildCollections(env);
  } else {
    // 临时/未知 cron（线上触发验证用）：增量轮转——每轮只做一段，避免超出 invocation 资源限额
    // 轮 A：scout + markScored + planner；轮 B：drainQueue(处理2个) + rebuildSite
    if (await acquireLock(env, 'verify-pipeline', 55_000)) {
      try {
        const last = await one<{ value: string }>(env, `SELECT value FROM task_state WHERE key = 'pipeline:phase'`);
        const phase = last?.value === 'A' ? 'B' : 'A';
        await run(env, `INSERT INTO task_state (key, value, updated_at) VALUES ('pipeline:phase', ?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, phase, nowIso());
        if (phase === 'A') {
          await scoutTick(env);
          await markScored(env);
          await planDay(env, Number(env.MAX_REPOS_PER_DAY));
        } else {
          const drained = await drainQueue(env);
          await rebuildSite(env);
          await run(env, `INSERT INTO task_state (key, value, updated_at) VALUES ('pipeline:last', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
            JSON.stringify({ phase, drained }), nowIso());
        }
      } finally {
        await releaseLock(env, 'verify-pipeline');
      }
    }
  }
}

async function isKilled(env: Env): Promise<boolean> {
  const r = await one<{ value: string }>(env, `SELECT value FROM task_state WHERE key = 'kill_switch'`);
  return r?.value === '1';
}

async function scoutTick(env: Env): Promise<{ new_candidates: number }> {
  if (await isKilled(env)) return { new_candidates: 0 };
  const token = env.GITHUB_TOKEN;
  const headers: Record<string, string> = { 'User-Agent': 'probe-scout', Accept: 'application/vnd.github+json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const perPage = 100;
  const maxPages = Number(env.SCOUT_MAX_PAGES ?? '3');
  let newCount = 0;
  let source = 'search_api';
  let fallback = false;
  const createdCutoff = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
  for (let page = 1; page <= maxPages; page++) {
    const q = `stars:>=${env.SCOUT_MIN_STARS ?? '80'} created:>${createdCutoff} sort:stars-desc`;
    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&per_page=${perPage}&page=${page}`;
    try {
      const r = await fetch(url, { headers });
      if (r.status === 429 || r.status === 403) {
        // E-01 降级：切 Trending 源
        fallback = true;
        await recordIncident(env, 'github_rate_limited', 'medium', { status: r.status, action: 'trending_fallback' });
        break;
      }
      const j = await r.json() as any;
      const items: GhRepo[] = (j.items ?? []).map(mapGh);
      if (items.length === 0) break;
      for (const it of items) {
        const { isNew } = await ingestRepo(env, it, source);
        if (isNew) newCount++;
      }
    } catch (e: any) {
      await recordIncident(env, 'scout_network_error', 'low', { page, error: e?.message ?? 'unknown' });
    }
  }
  if (fallback) {
    await trendingFallback(env, headers);
  }
  await markScored(env);
  return { new_candidates: newCount };
}

function mapGh(it: any): GhRepo {
  return {
    full_name: it.full_name, html_url: it.html_url, description: it.description ?? '', language: it.language ?? 'unknown',
    topics: it.topics ?? [], license: it.license ? { spdx_id: it.license.spdx_id } : null,
    created_at: it.created_at, stargazers_count: it.stargazers_count, forks_count: it.forks_count, open_issues_count: it.open_issues_count,
  };
}

async function trendingFallback(env: Env, headers: Record<string, string>): Promise<void> {
  // 抓 github.com/trending（无 API，HTML 解析精简版：拿仓库全名列表）
  try {
    const r = await fetch('https://github.com/trending?since=weekly', { headers });
    if (!r.ok) return;
    const html = await r.text();
    const re = /href="\/([\w.-]+\/[\w.-]+)\/?"\s/g;
    const names = new Set<string>();
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) && names.size < 100) {
      const name = m[1];
      if (!name.includes('/') || name.startsWith('site') || name.startsWith('topics') || name.split('/').length > 2) continue;
      names.add(name);
    }
    // 拉元数据入库（逐个 API 调用）
    for (const fullName of [...names].slice(0, 30)) {
      try {
        const r2 = await fetch(`https://api.github.com/repos/${fullName}`, { headers });
        if (!r2.ok) continue;
        await ingestRepo(env, mapGh(await r2.json()), 'trending_fallback');
      } catch { /* skip */ }
    }
  } catch { /* 网络失败静默 */ }
}

// 队列消费：queued → safety → lab → writer → factgate → publish（逐个处理，控制成本）
async function drainQueue(env: Env): Promise<{ processed: number }> {
  if (await isKilled(env)) return { processed: 0 };
  let processed = 0;
  const rows = await all<any>(env, `SELECT cd.id, r.full_name, r.description, r.language, r.topics, cd.status
    FROM candidate cd JOIN repo r ON r.id = cd.repo_id
    WHERE cd.status = 'queued' ORDER BY cd.heat DESC LIMIT 3`);
  for (const row of rows) {
    await processCandidate(env, row.id, row.full_name);
    processed++;
  }
  return { processed };
}

// ---------- 全链路 ----------
export async function runFullPipeline(env: Env, maxItems = 3): Promise<any> {
  const out: any = { steps: [], errors: [] };
  // 1. Scout（若用 fixture 则跳过网络）
  try {
    const s = await scoutTick(env);
    out.steps.push({ step: 'scout', ...s });
  } catch (e: any) { out.errors.push(`scout: ${e.message}`); }
  await markScored(env);
  // 2. Planner
  try {
    const p = await planDay(env, Number(env.MAX_REPOS_PER_DAY));
    out.steps.push({ step: 'planner', selected: p.selected.length, no_candidate: p.no_candidate });
    if (p.no_candidate) return out;
  } catch (e: any) { out.errors.push(`planner: ${e.message}`); return out; }
  // 3-6. Safety → Lab → Writer → FactGate → Publish
  const rows = await all<any>(env, `SELECT cd.id, r.full_name FROM candidate cd JOIN repo r ON r.id = cd.repo_id
    WHERE cd.status = 'queued' ORDER BY cd.heat DESC LIMIT ?`, maxItems);
  for (const row of rows) {
    try {
      const r = await processCandidate(env, row.id, row.full_name);
      out.steps.push({ step: 'pipeline', candidate: row.full_name, ...r });
    } catch (e: any) { out.errors.push(`${row.full_name}: ${e.message}`); }
  }
  // 7. Site
  try {
    await rebuildSite(env);
    out.steps.push({ step: 'site', ok: true });
  } catch (e: any) { out.errors.push(`site: ${e.message}`); }
  // 持久化执行结果（可观测性：D1 直读）
  try {
    await run(env, `INSERT INTO task_state (key, value, updated_at) VALUES ('pipeline:last', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      JSON.stringify(out).slice(0, 5000), nowIso());
  } catch { /* ignore */ }
  return out;
}

async function processCandidate(env: Env, candidateId: string, fullName: string): Promise<any> {
  // Safety
  await run(env, `UPDATE candidate SET status = 'prescanning', updated_at = ? WHERE id = ?`, nowIso(), candidateId);
  const branch = await defaultBranch(env, fullName);
  const safety = await runSafety(env, candidateId, fullName, branch);
  if (safety.verdict === 'unsafe') {
    await run(env, `UPDATE candidate SET status = 'blocked', verdict = 'unsafe', updated_at = ? WHERE id = ?`, nowIso(), candidateId);
    return { verdict: 'unsafe', blocked: true };
  }
  if (safety.verdict === 'blocked_pending') {
    await run(env, `UPDATE candidate SET status = 'blocked', updated_at = ? WHERE id = ?`, nowIso(), candidateId);
    return { verdict: 'blocked_pending', blocked: true };
  }
  // Lab
  await run(env, `UPDATE candidate SET status = 'testing', updated_at = ? WHERE id = ?`, nowIso(), candidateId);
  const lab = await runLab(env, candidateId, fullName, branch);
  await run(env, `UPDATE candidate SET status = ?, verdict = ?, updated_at = ? WHERE id = ?`, lab.verdict, lab.verdict, nowIso(), candidateId);
  if (lab.verdict === 'untestable') return { verdict: 'untestable' };

  // Writer
  const stars = await one<any>(env, `SELECT s.stars FROM repo_snapshot s JOIN candidate c ON c.repo_id = s.repo_id WHERE c.id = ? ORDER BY s.ts DESC LIMIT 1`, candidateId);
  const repoRow = await one<any>(env, `SELECT r.* FROM repo r JOIN candidate c ON c.repo_id = r.id WHERE c.id = ?`, candidateId);
  const facts: LabFacts = {
    repo_full_name: fullName, repo_url: repoRow.url, stars_at_test: stars?.stars ?? 0, language: repoRow.language,
    verdict: lab.verdict, build_seconds: lab.build_seconds, run_seconds: lab.run_seconds, exit_code: lab.exit_code,
    files_scanned: lab.files_scanned, online_checks: lab.online_checks.map(o => ({ name: o.name, status: o.status, detail: o.detail })),
    has_readme: lab.has_readme, has_install_doc: lab.has_install_doc, description: repoRow.description, evidence_ids: lab.evidence_ids,
    issues_found: lab.issues, repo_created_at: repoRow.created_at, topics: JSON.parse(repoRow.topics ?? '[]'),
  };
  const bundle = buildBundle(facts, new Map());
  bundle.candidate_id = candidateId;
  // FactGate
  const evRows = await all<any>(env, `SELECT e.id, e.kind FROM evidence e JOIN lab_run lr ON lr.id = e.lab_run_id WHERE lr.candidate_id = ?`, candidateId);
  const evIds = new Set(evRows.map(e => e.id));
  const kinds = new Set(evRows.map(e => e.kind));
  const ctx: FactContext = {
    facts: {
      build_seconds: lab.build_seconds, run_seconds: lab.run_seconds, exit_code: lab.exit_code, verdict: lab.verdict,
      files_scanned: lab.files_scanned, stars_at_test: stars?.stars ?? 0, language: repoRow.language,
      online_checks: lab.online_checks.map(o => ({ name: o.name, status: o.status })),
      evidence_exists: { build_log: kinds.has('build_log'), run_log: kinds.has('run_log'), file_scan: kinds.has('file_scan'), online_check: kinds.has('online_check') },
      has_screenshot: false,
    },
    evidenceIds: evIds,
  };
  const qa = runFactGate(bundle, ctx);
  const contentId = uuid();
  let contentStatus = 'ready_to_publish';
  if (qa.pass) {
    // 暂存 content
    await run(env, `INSERT INTO content (id, candidate_id, version, status, bundle, qa, prompt_versions, model_versions, created_at, updated_at)
      VALUES (?, ?, 1, 'ready_to_publish', ?, ?, '{}', '{}', ?, ?)`,
      contentId, candidateId, JSON.stringify(bundle), JSON.stringify({ pass: true, round: 1, reasons: [] }), nowIso(), nowIso());
    await run(env, `UPDATE candidate SET status = 'ready_to_publish', updated_at = ? WHERE id = ?`, nowIso(), candidateId);
  } else {
    // 打回 ≤2 轮：这里第 1 轮失败记录（模板引擎不会失败；篡改测试时第 2 轮仍失败 → qa_failed）
    await run(env, `INSERT INTO content (id, candidate_id, version, status, bundle, qa, prompt_versions, model_versions, created_at, updated_at)
      VALUES (?, ?, 1, 'qa_failed', ?, ?, '{}', '{}', ?, ?)`,
      contentId, candidateId, JSON.stringify(bundle), JSON.stringify({ pass: false, round: 1, reasons: qa.reasons }), nowIso(), nowIso());
    await run(env, `UPDATE candidate SET status = 'qa_failed', updated_at = ? WHERE id = ?`, nowIso(), candidateId);
    return { verdict: lab.verdict, qa: 'failed', reasons: qa.reasons };
  }
  // Publish（site 全自动 + 其他平台 manual_required 发布包）
  const pubSite = await publish(env, contentId, bundle, 'site');
  const others = ['x', 'wechat', 'xiaohongshu', 'bilibili', 'douyin'];
  for (const platform of others) {
    await publish(env, contentId, bundle, platform);
  }
  await run(env, `UPDATE candidate SET status = 'published', updated_at = ? WHERE id = ?`, nowIso(), candidateId);
  return { verdict: lab.verdict, qa: 'passed', site_url: pubSite.url, publications: 6 };
}

async function defaultBranch(env: Env, fullName: string): Promise<string> {
  const headers: Record<string, string> = { 'User-Agent': 'probe-lab' };
  if (env.GITHUB_TOKEN) headers['Authorization'] = `Bearer ${env.GITHUB_TOKEN}`;
  try {
    const r = await fetch(`https://api.github.com/repos/${fullName}`, { headers });
    if (r.ok) {
      const j = await r.json() as any;
      return j.default_branch ?? 'main';
    }
  } catch { /* fallthrough */ }
  return 'main';
}

async function rebuildSite(env: Env): Promise<void> {
  // 失败保旧版本（E-12）：先全部生成成功再交换 site_cache
  const generated = new Map<string, string>();
  // 静态页
  generated.set('methodology', await renderSite(env, 'methodology', {}));
  generated.set('about', await renderSite(env, 'about', {}));
  // 首页（默认今日榜 + 统计 + 分类 facets）
  const [lb, stats, langFacets, topicFacets] = await Promise.all([
    getLeaderboard(env, 'day'), getSiteStats(env), getLanguageFacets(env), getTopicFacets(env),
  ]);
  generated.set('home', await renderSite(env, 'home', { lb, stats, langFacets, topicFacets, period: 'day' }));
  // 周报页
  generated.set('weekly', await renderSite(env, 'weekly', await getWeeklyReport(env) as any));
  // 分类总览页
  generated.set('collections', await renderSite(env, 'collections', { langFacets, topicFacets }));
  // 项目页（所有 ready/published）
  const repos = await all<any>(env, `SELECT DISTINCT r.full_name FROM candidate c JOIN repo r ON r.id = c.repo_id WHERE c.status IN ('ready_to_publish', 'published', 'qa_failed', 'untestable')`);
  for (const r of repos) {
    const data = await getRepoPageData(env, r.full_name);
    if (data) generated.set(`repo:${r.full_name}`, await renderSite(env, 'repo', data as any));
  }
  // 分类详情页（每个语言 facet 一个）
  for (const l of langFacets.slice(0, 20)) {
    const d = await getCollectionDetail(env, `lang:${l.language.toLowerCase()}`);
    if (d && d.items.length > 0) generated.set(`collection:lang:${l.language.toLowerCase()}`, await renderSite(env, 'collection', d as any));
  }
  // 交换缓存（全部生成成功才写）
  for (const [key, html] of generated) {
    await run(env, `INSERT INTO site_cache (key, value, content_type, generated_at) VALUES (?, ?, 'text/html; charset=utf-8', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, generated_at = excluded.generated_at`,
      `page:${key}`, html, nowIso());
  }
  // feeds
  const lb2 = await getLeaderboard(env, 'week');
  await run(env, `INSERT INTO site_cache (key, value, content_type, generated_at) VALUES ('xml:rss', ?, 'application/rss+xml', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, generated_at = excluded.generated_at`,
    await renderSite(env, 'rss', lb2 as any), nowIso());
  await run(env, `INSERT INTO site_cache (key, value, content_type, generated_at) VALUES ('xml:sitemap', ?, 'application/xml', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, generated_at = excluded.generated_at`,
    await renderSite(env, 'sitemap', lb2 as any), nowIso());
  await run(env, `INSERT INTO site_cache (key, value, content_type, generated_at) VALUES ('xml:feed.json', ?, 'application/json', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, generated_at = excluded.generated_at`,
    await renderSite(env, 'feed.json', lb2 as any), nowIso());
  await run(env, `INSERT INTO site_cache (key, value, content_type, generated_at) VALUES ('xml:llms.txt', ?, 'text/plain', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, generated_at = excluded.generated_at`,
    await renderSite(env, 'llms.txt', lb2 as any), nowIso());
}

function notFoundPage(): string {
  return `<!doctype html><html lang="zh-CN"><body style="font-family:sans-serif;text-align:center;padding:4rem"><h1>404</h1><p>该项目暂无实测记录。</p><a href="/">返回首页</a></body></html>`;
}

// Worker 导出
export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    await scheduled(env, event);
  },
} satisfies ExportedHandler<Env>;
