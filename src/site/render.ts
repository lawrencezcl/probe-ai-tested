// 站点渲染层 v2：排行榜 / 分类 / 大屏 / 详情
import type { Env } from '../types.ts';
import type { LeaderboardItem, SiteStats, DashboardData } from './queries.ts';

export type SitePage = 'home' | 'repo' | 'collections' | 'collection' | 'methodology' | 'about' | 'admin' | 'rss' | 'feed.json' | 'llms.txt' | 'sitemap';

export interface HomeData { lb: { items: LeaderboardItem[]; total: number }; stats: SiteStats; langFacets: Array<{ language: string; count: number }>; topicFacets: Array<{ topic: string; count: number }>; period: string; }
export interface CollectionData { slug: string; title: string; kind: 'language' | 'topic'; items: LeaderboardItem[]; }

export async function renderSite(env: Env, page: SitePage, data: any): Promise<string> {
  const siteName = env.SITE_NAME ?? 'Probe';
  const siteUrl = env.SITE_URL ?? '';
  switch (page) {
    case 'home': return renderHome(siteName, siteUrl, data);
    case 'repo': return renderRepo(siteName, siteUrl, data);
    case 'collections': return renderCollections(siteName, siteUrl, data);
    case 'collection': return renderCollectionDetail(siteName, siteUrl, data);
    case 'methodology': return renderMethodology(siteName, siteUrl);
    case 'about': return renderAbout(siteName, siteUrl);
    case 'admin': return renderAdmin(siteName, siteUrl, data);
    case 'rss': return renderRss(siteName, siteUrl, data?.items ?? []);
    case 'feed.json': return renderFeedJson(siteName, siteUrl, data?.items ?? []);
    case 'llms.txt': return renderLlmsTxt(siteName, siteUrl, data?.items ?? []);
    case 'sitemap': return renderSitemap(siteUrl, data?.items ?? []);
    default: return '<h1>404</h1>';
  }
}

// ---------- 布局 ----------
function layout(title: string, siteName: string, siteUrl: string, body: string, opts: { activeNav?: string; wide?: boolean } = {}): string {
  const active = opts.activeNav ?? '';
  const nav = (href: string, key: string, label: string) => `<a href="${href}" class="${active === key ? 'active' : ''}">${label}</a>`;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(siteName)}</title>
<meta name="description" content="AI 实测开源项目排行榜：结论与证据，不编造。">
<link rel="alternate" type="application/rss+xml" title="RSS" href="/rss.xml">
<style>
:root{--bg:#0b1120;--card:#111a2e;--card2:#18233d;--fg:#e6edf7;--muted:#8b9bb4;--accent:#38bdf8;--accent2:#818cf8;--ok:#4ade80;--warn:#fbbf24;--bad:#f87171;--line:#1f2c49}
*{box-sizing:border-box}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;background:var(--bg);color:var(--fg);line-height:1.6}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
.wrap{max-width:1180px;margin:0 auto;padding:0 1rem}
.wrap.narrow{max-width:860px}
header{position:sticky;top:0;z-index:50;background:rgba(11,17,32,.93);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
header .wrap{display:flex;justify-content:space-between;align-items:center;height:56px;flex-wrap:wrap}
.logo{display:flex;align-items:center;gap:.5rem;font-weight:800;font-size:1.15rem;color:var(--fg);text-decoration:none}
.logo:hover{text-decoration:none}
.logo .dot{width:10px;height:10px;border-radius:3px;background:linear-gradient(135deg,var(--accent),var(--accent2));display:inline-block}
nav a{margin-left:1.2rem;color:var(--muted);font-size:.95rem;text-decoration:none}
nav a.active,nav a:hover{color:var(--accent)}
main{min-height:70vh;padding:1.4rem 0 3rem}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:1.1rem 1.25rem;margin:.75rem 0}
.badge{display:inline-block;padding:.13rem .62rem;border-radius:99px;font-size:.78rem;font-weight:600;white-space:nowrap}
.badge.verified,.badge.partially_verified{background:rgba(74,222,128,.12);color:var(--ok);border:1px solid rgba(74,222,128,.25)}
.badge.build_failed,.badge.unsafe{background:rgba(248,113,113,.12);color:var(--bad);border:1px solid rgba(248,113,113,.3)}
.badge.untestable,.badge.static_review{background:rgba(251,191,36,.12);color:var(--warn);border:1px solid rgba(251,191,36,.25)}
.muted{color:var(--muted);font-size:.88rem}
.statgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:.7rem;margin:1rem 0}
.stat{background:linear-gradient(160deg,var(--card2),var(--card));border:1px solid var(--line);border-radius:12px;padding:.9rem 1rem}
.stat .num{font-size:1.7rem;font-weight:800;color:var(--accent)}
.stat .label{font-size:.8rem;color:var(--muted);margin-top:.15rem}
table{width:100%;border-collapse:collapse;margin:.5rem 0;font-size:.92rem}
td,th{border-bottom:1px solid var(--line);padding:.55rem .65rem;text-align:left}
th{color:var(--muted);font-weight:600;font-size:.78rem;text-transform:uppercase;letter-spacing:.04em}
tr:hover td{background:rgba(56,189,248,.04)}
.rank{display:inline-flex;align-items:center;justify-content:center;min-width:30px;height:30px;border-radius:8px;font-weight:800;font-size:.95rem;background:var(--card2);color:var(--muted)}
.rank.r1{background:linear-gradient(135deg,#fde047,#f59e0b);color:#422006}
.rank.r2{background:linear-gradient(135deg,#e2e8f0,#94a3b8);color:#1e293b}
.rank.r3{background:linear-gradient(135deg,#fdba74,#d97706);color:#431407}
.heat{font-variant-numeric:tabular-nums;color:var(--accent2);font-weight:700}
.chip{display:inline-block;padding:.2rem .7rem;border-radius:99px;border:1px solid var(--line);background:var(--card);color:var(--muted);font-size:.82rem;margin:.15rem .25rem .15rem 0;text-decoration:none}
a.chip:hover{border-color:var(--accent);color:var(--accent);text-decoration:none}
.chip.on{border-color:var(--accent);color:var(--accent);background:rgba(56,189,248,.08)}
.filterbar{display:flex;flex-wrap:wrap;gap:.4rem;align-items:center;margin:.6rem 0 1rem}
.langpill{display:inline-block;padding:.1rem .55rem;border-radius:6px;background:var(--card2);color:var(--accent);font-size:.78rem;font-weight:600;font-family:ui-monospace,monospace}
.leader-row{display:flex;align-items:center;gap:1rem;padding:.85rem 1rem;border-bottom:1px solid var(--line)}
.leader-row:hover{background:rgba(56,189,248,.05)}
.leader-main{flex:1;min-width:0}
.leader-title{font-weight:700;font-size:1rem;display:flex;align-items:center;gap:.55rem;flex-wrap:wrap}
.leader-sum{color:var(--muted);font-size:.88rem;margin:.2rem 0;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.leader-meta{color:var(--muted);font-size:.8rem}
.leader-heat{text-align:right;min-width:92px}
.leader-heat .h{font-size:1.25rem;font-weight:800;color:var(--accent2)}
.leader-heat .s{font-size:.75rem;color:var(--muted)}
footer{border-top:1px solid var(--line);margin-top:2rem;padding:1.4rem 0 2rem;color:var(--muted);font-size:.85rem}
code,pre{background:#0a0f1d;border-radius:6px;padding:.1rem .4rem;font-size:.88rem;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
pre{padding:.9rem;overflow:auto;border:1px solid var(--line)}
.funnel-step{display:flex;align-items:center;gap:.8rem;margin:.45rem 0}
.funnel-bar{height:22px;border-radius:6px;background:linear-gradient(90deg,var(--accent),var(--accent2));min-width:4px}
.funnel-label{font-size:.88rem;white-space:nowrap}
.funnel-num{font-weight:700;font-size:.95rem;color:var(--accent);margin-left:auto}
.grid2{display:grid;grid-template-columns:1fr;gap:.75rem}
@media(min-width:900px){.grid2{grid-template-columns:1fr 1fr}}
.donut-legend{display:flex;flex-wrap:wrap;gap:.6rem;font-size:.85rem;margin-top:.5rem}
.dl-item{display:inline-flex;align-items:center;gap:.35rem}
.dl-dot{width:10px;height:10px;border-radius:3px}
h1{font-size:1.5rem;margin:.5rem 0 .8rem}h2{font-size:1.12rem;margin:.3rem 0}
.btn{display:inline-block;padding:.45rem 1.1rem;border-radius:9px;border:1px solid var(--line);background:var(--card2);color:var(--fg);font-size:.9rem;cursor:pointer;font-weight:600;text-decoration:none}
.btn:hover{border-color:var(--accent)}
.btn.danger{border-color:rgba(248,113,113,.4);color:var(--bad)}
.empty{padding:2.5rem 1rem;text-align:center;color:var(--muted)}
</style>
</head>
<body>
<header><div class="wrap">
<a class="logo" href="/"><span class="dot"></span>🔬 ${esc(siteName)}</a>
<nav>
${nav('/', 'home', '榜单')}
${nav('/collections', 'collections', '分类')}
${nav('/admin', 'admin', '大屏')}
${nav('/methodology', 'methodology', '方法论')}
${nav('/about', 'about', '关于')}
</nav>
</div></header>
<main class="${opts.wide ? '' : 'narrow'} wrap">
${body}
</main>
<footer><div class="wrap">
<p>本站全部内容由 AI 自动生成并标注。实测环境：Cloudflare Workers（静态分析 + 在线验证，无 Docker 沙箱）。数据与结论均绑定证据哈希，可复核。<a href="/methodology">能力边界声明</a>。</p>
<p><a href="/api/v1/leaderboard">JSON API</a> · <a href="/llms.txt">llms.txt</a> · <a href="/sitemap.xml">Sitemap</a> · <a href="/rss.xml">RSS</a> · <a href="/feed.json">JSON Feed</a></p>
</div></footer>
<script>
(function(){var s=localStorage.getItem('probe_sid')||Math.random().toString(36).slice(2);localStorage.setItem('probe_sid',s);
var u=new URL(location.href);var img=new Image();
img.src='/collect.gif?event=page_view&path='+encodeURIComponent(location.pathname)+'&utm_source='+encodeURIComponent(u.searchParams.get('utm_source')||'')+'&session_id='+s;})();
</script>
</body>
</html>`;
}

function esc(s: string): string {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]!));
}

// ---------- 首页：排行榜 ----------
function renderHome(siteName: string, siteUrl: string, d: HomeData): string {
  const items = d.lb.items;
  const periods: Array<[string, string]> = [['day', '今日'], ['week', '本周'], ['month', '本月'], ['all', '总榜']];
  const periodChips = periods.map(([k, label]) => `<a class="chip ${d.period === k ? 'on' : ''}" href="/?period=${k}">${label}</a>`).join('');
  const langChips = (d.langFacets ?? []).slice(0, 14).map(l =>
    `<a class="chip" href="/collections/lang:${esc(l.language.toLowerCase())}">${esc(l.language)} <b>${l.count}</b></a>`).join('');
  const topicChips = (d.topicFacets ?? []).slice(0, 16).map(t =>
    `<a class="chip" href="/collections/topic:${esc(t.topic)}">#${esc(t.topic)} <b>${t.count}</b></a>`).join('');

  const rows = items.map(it => {
    const [owner, name] = it.full_name.split('/');
    const rankCls = it.rank! <= 3 ? `r${it.rank}` : '';
    return `<div class="leader-row">
<div class="rank ${rankCls}">${it.rank}</div>
<div class="leader-main">
  <div class="leader-title"><a href="/repo/${esc(owner)}/${esc(name)}">${esc(name)}</a>
    <span class="muted" style="font-weight:400;font-size:.82rem">${esc(owner)}</span>
    <span class="badge ${esc(it.verdict)}">${verdictLabel(it.verdict)}</span>
    <span class="langpill">${esc(it.language)}</span>
  </div>
  <div class="leader-sum">${esc(it.summary_80 || it.description || '')}</div>
  <div class="leader-meta">⭐ ${esc(String(it.stars ?? 0))} · 实测于 ${esc((it.tested_at ?? '').slice(0, 10))}</div>
</div>
<div class="leader-heat"><div class="h">${esc(String(it.heat))}</div><div class="s">热度</div></div>
</div>`;
  }).join('');

  const empty = items.length === 0 ? `<div class="empty">该周期暂无已实测项目。Scout 每小时抓取新热点，稍后再看。</div>` : '';

  return layout('AI 实测开源项目排行榜', siteName, siteUrl, `
<h1>🔥 AI 实测排行榜</h1>
<div class="statgrid">
<div class="stat"><div class="num">${d.stats.repos_total}</div><div class="label">发现仓库</div></div>
<div class="stat"><div class="num">${d.stats.published}</div><div class="label">已实测发布</div></div>
<div class="stat"><div class="num">${d.stats.evidence_total}</div><div class="label">证据包</div></div>
<div class="stat"><div class="num">${d.stats.languages}</div><div class="label">覆盖语言</div></div>
<div class="stat"><div class="num">${d.stats.blocked}</div><div class="label">安全拦截</div></div>
</div>

<div class="filterbar">
<span class="muted">周期：</span>${periodChips}
</div>

<div class="card" style="padding:.4rem .4rem 0">
${rows}${empty}
</div>

<div class="grid2" style="margin-top:1.2rem">
<div class="card"><h2>💻 按语言分类</h2>${langChips || '<span class="muted">暂无</span>'}</div>
<div class="card"><h2>🏷️ 按主题分类</h2>${topicChips || '<span class="muted">暂无</span>'}</div>
</div>
<p class="muted" style="margin-top:1rem">榜单共 ${d.lb.total} 条 · 更新：${esc((d.stats.last_generated ?? '').slice(0, 19).replace('T', ' '))}</p>`, { activeNav: 'home', wide: true });
}

// ---------- 分类总览 ----------
function renderCollections(siteName: string, siteUrl: string, data: { langFacets: Array<{ language: string; count: number }>; topicFacets: Array<{ topic: string; count: number }> }): string {
  const langCards = (data.langFacets ?? []).map(l => `
<a class="card" href="/collections/lang:${esc(l.language.toLowerCase())}" style="display:block">
  <div style="display:flex;justify-content:space-between;align-items:center">
    <span style="font-weight:700;font-size:1.05rem">${esc(l.language)}</span>
    <span class="heat">${l.count} 个项目</span>
  </div>
</a>`).join('');
  const topicChips = (data.topicFacets ?? []).map(t =>
    `<a class="chip" href="/collections/topic:${esc(t.topic)}">#${esc(t.topic)} <b>${t.count}</b></a>`).join('');
  return layout('全部分类', siteName, siteUrl, `
<h1>📚 项目分类</h1>
<p class="muted">按编程语言与主题自动归类，点击进入分类榜单。</p>
<div class="grid2">
<div><h2>💻 编程语言</h2>${langCards || '<div class="empty">暂无语言分类</div>'}</div>
<div><h2>🏷️ 主题标签</h2><div class="card">${topicChips || '暂无'}</div></div>
</div>`, { activeNav: 'collections', wide: true });
}

// ---------- 分类详情榜 ----------
function renderCollectionDetail(siteName: string, siteUrl: string, d: CollectionData): string {
  const rows = d.items.map(it => {
    const [owner, name] = it.full_name.split('/');
    const rankCls = it.rank! <= 3 ? `r${it.rank}` : '';
    return `<div class="leader-row">
<div class="rank ${rankCls}">${it.rank}</div>
<div class="leader-main">
  <div class="leader-title"><a href="/repo/${esc(owner)}/${esc(name)}">${esc(name)}</a>
    <span class="muted" style="font-weight:400;font-size:.82rem">${esc(owner)}</span>
    <span class="badge ${esc(it.verdict)}">${verdictLabel(it.verdict)}</span>
    <span class="langpill">${esc(it.language)}</span>
  </div>
  <div class="leader-sum">${esc(it.summary_80 || '')}</div>
</div>
<div class="leader-heat"><div class="h">${esc(String(it.heat))}</div><div class="s">热度</div></div>
</div>`;
  }).join('');
  return layout(d.title, siteName, siteUrl, `
<a href="/collections" class="muted">← 返回全部分类</a>
<h1>${esc(d.title)}</h1>
<p class="muted">${d.kind === 'language' ? '按编程语言归类' : '按主题标签归类'} · 按热度排序 · 共 ${d.items.length} 个</p>
<div class="card" style="padding:.4rem .4rem 0">${rows || '<div class="empty">该分类暂无实测项目</div>'}</div>`, { activeNav: 'collections', wide: true });
}

// ---------- 大屏 ----------
function renderAdmin(siteName: string, siteUrl: string, d: DashboardData): string {
  const vColors: Record<string, string> = { partially_verified: '#4ade80', static_review: '#fbbf24', build_failed: '#f87171', untestable: '#94a3b8', unsafe: '#ef4444', verified: '#22c55e' };
  const legend = d.stats.verdicts.map(v => `<span class="dl-item"><span class="dl-dot" style="background:${vColors[v.verdict] ?? '#818cf8'}"></span>${verdictLabel(v.verdict)} <b>${v.count}</b></span>`).join('');
  const maxFunnel = Math.max(...d.funnel.map(f => f.count), 1);
  const funnel = d.funnel.map(f => `
<div class="funnel-step">
<span class="funnel-label">${esc(f.stage)}</span>
<div class="funnel-bar" style="width:${Math.max(4, Math.round(f.count / maxFunnel * 400))}px"></div>
<span class="funnel-num">${f.count}</span>
</div>`).join('');
  const langRows = d.languages.slice(0, 12).map(l => `<tr><td><span class="langpill">${esc(l.language)}</span></td><td class="heat">${l.count}</td></tr>`).join('');
  const blockedRows = d.blockedList.map(b => `<tr><td>${esc(b.full_name)}</td><td><span class="muted">${esc(b.reasons)}</span></td></tr>`).join('');
  const queueRows = d.queue.map(q => `<tr><td>${esc(q.full_name)}</td><td><span class="badge ${q.status === 'queued' ? 'static_review' : 'partially_verified'}">${esc(q.status)}</span></td><td class="heat">${q.heat}</td></tr>`).join('');
  const pubRows = d.recentPublished.map(p => `<tr><td><a href="/repo/${esc(p.full_name)}">${esc(p.full_name)}</a></td><td><span class="badge ${esc(p.verdict)}">${verdictLabel(p.verdict)}</span></td><td class="muted">${esc((p.published_at ?? '').slice(0, 16).replace('T', ' '))}</td></tr>`).join('');
  const platRows = d.platformStats.map(p => `<tr><td>${esc(p.platform)}</td><td>${esc(p.status)}</td><td class="heat">${p.count}</td></tr>`).join('');
  const incRows = d.incidents.map(i => `<tr><td><span class="badge ${i.severity === 'critical' ? 'unsafe' : i.severity === 'medium' ? 'static_review' : 'untestable'}">${esc(i.severity)}</span></td><td>${esc(i.kind)}</td><td class="muted">${esc(String(i.detail).slice(0, 60))}</td></tr>`).join('');

  return layout('运营大屏', siteName, siteUrl, `
<h1>📊 运营大屏</h1>
<div class="statgrid">
<div class="stat"><div class="num">${d.stats.repos_total}</div><div class="label">发现仓库</div></div>
<div class="stat"><div class="num">${d.stats.published}</div><div class="label">已发布</div></div>
<div class="stat"><div class="num">${d.stats.evidence_total}</div><div class="label">证据包</div></div>
<div class="stat"><div class="num">${d.stats.blocked}</div><div class="label">安全拦截</div></div>
<div class="stat"><div class="num">${d.stats.untestable}</div><div class="label">无法实测</div></div>
</div>

<div class="grid2">
<div class="card"><h2>🔄 流水线漏斗</h2>${funnel}</div>
<div class="card"><h2>🥧 结论分布</h2>
<div class="donut-legend">${legend}</div>
<h2 style="margin-top:1rem">💻 语言分布</h2>
<table><tr><th>语言</th><th>项目数</th></tr>${langRows}</table>
</div>
</div>

<div class="grid2">
<div class="card"><h2>✅ 最近发布</h2><table><tr><th>项目</th><th>结论</th><th>时间</th></tr>${pubRows}</table></div>
<div class="card"><h2>🚦 处理队列</h2><table><tr><th>项目</th><th>状态</th><th>热度</th></tr>${queueRows}</table>
<h2 style="margin-top:1rem">📡 平台发布状态</h2><table><tr><th>平台</th><th>状态</th><th>数量</th></tr>${platRows}</table>
</div>
</div>

<div class="grid2">
<div class="card"><h2>🚫 红榜（安全拦截）</h2><table><tr><th>仓库</th><th>原因</th></tr>${blockedRows}</table></div>
<div class="card"><h2>⚠️ 事件日志</h2><table><tr><th>级别</th><th>类型</th><th>详情</th></tr>${incRows || '<tr><td colspan=3 class="muted">无事件</td></tr>'}</table></div>
</div>

<div class="card"><h2>🎛️ 运维操作</h2>
<a class="btn danger" href="/admin/kill">⛔ 开启熔断</a>
<a class="btn" href="/admin/unkill" style="margin-left:.5rem">♻️ 解除熔断</a>
<a class="btn" href="/admin/metrics" style="margin-left:.5rem">🛠 原始 JSON</a>
</div>`, { activeNav: 'admin', wide: true });
}

// ---------- 项目页 ----------
function renderRepo(siteName: string, siteUrl: string, data: any): string {
  const d = data;
  const evList = (d.evidence ?? []).map((e: any) => `<li><code>${esc(e.kind)}</code> <span class="muted">sha256:${esc(e.sha256.slice(0, 16))}…</span></li>`).join('');
  const claimsRows = (d.claims ?? []).map((c: any) => `<tr><td>${esc(c.text)}</td><td><code>${esc(c.field)}</code></td><td>${c.source === 'evidence' ? '证据' : '仓库元数据'}</td></tr>`).join('');
  const onlineRows = (d.online_checks ?? []).map((o: any) => `<tr><td>${esc(o.name)}</td><td>${o.status === 'pass' ? '✅' : o.status === 'fail' ? '❌' : '⏭️'} ${esc(o.detail ?? '')}</td></tr>`).join('');
  const faq = (d.faq ?? []).map((f: any) => `<div class="card"><h2>${esc(f.q)}</h2><p>${esc(f.a)}</p></div>`).join('');
  const schema = `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'TechArticle', headline: d.titles_site, datePublished: d.tested_at,
    author: { '@type': 'Organization', name: siteName }, about: d.repo?.full_name,
  })}</script>`;
  return layout(d.titles_site ?? d.repo?.full_name, siteName, siteUrl, `
<article>
<div style="display:flex;gap:.6rem;flex-wrap:wrap;align-items:center;margin-top:.5rem">
<h1 style="margin:0">${esc(d.repo.full_name)}</h1>
<span class="badge ${esc(d.verdict)}" style="font-size:.95rem">${verdictLabel(d.verdict)}</span>
<span class="langpill">${esc(d.repo.language)}</span>
</div>
<p class="muted">${esc(d.repo.description ?? '')}</p>
<p style="font-size:1.05rem">${esc(d.summary_80)}</p>

<div class="statgrid">
<div class="stat"><div class="num">⭐ ${esc(String(d.repo.stars))}</div><div class="label">Stars（实测时）</div></div>
<div class="stat"><div class="num">${esc(fmtSec(d.build_seconds))}</div><div class="label">构建耗时</div></div>
<div class="stat"><div class="num">${esc(String(d.files_scanned))}</div><div class="label">扫描文件</div></div>
<div class="stat"><div class="num">${esc(String((d.evidence ?? []).length))}</div><div class="label">证据包</div></div>
</div>

${onlineRows ? `<div class="card"><h2>🔍 在线验证</h2><table><tr><th>检查项</th><th>结果</th></tr>${onlineRows}</table></div>` : ''}

<div class="card"><h2>📄 实测报告</h2>
<pre style="white-space:pre-wrap">${esc(d.article_markdown)}</pre>
</div>

<div class="card"><h2>⚖️ 事实断言 Claims（${(d.claims ?? []).length} 条，全部绑定证据）</h2>
<table><tr><th>断言</th><th>字段</th><th>来源</th></tr>${claimsRows}</table>
</div>

<div class="card"><h2>🧾 证据包</h2><ul>${evList || '<li class="muted">（untestable 项目无证据包）</li>'}</ul>
<p class="muted">最后实测：${esc(String(d.tested_at).slice(0, 19).replace('T', ' '))}</p></div>

${faq}
<p><a href="${esc(d.repo.url)}" rel="noopener nofollow" class="btn">前往 GitHub 仓库 ↗</a></p>
</article>
${schema}`);
}

// ---------- 方法论 ----------
function renderMethodology(siteName: string, siteUrl: string): string {
  return layout('方法论与能力边界', siteName, siteUrl, `
<h1>我们怎么实测</h1>
<div class="card"><h2>六步流水线</h2>
<ol>
<li><b>发现 Scout</b>：每小时扫描 GitHub 近 7 天新建且 Star ≥ 80 的仓库（Search API + Trending 双源降级）。</li>
<li><b>安全预检 Safety</b>：拉取 package.json / Dockerfile / README / 安装脚本，规则扫描（curl|sh、反向 shell、云元数据探测、挖矿特征等 7 高置信 + 5 中置信模式）。命中危险特征 → 拒绝实测。</li>
<li><b>实测 Lab</b>：静态分析 + 在线验证（仓库可达性、文档完整性、构建配置解析、分支 HEAD）。</li>
<li><b>写作 Writer</b>：模板引擎从证据字段确定性生成，每个数字绑定证据编号。</li>
<li><b>事实门禁 FactGate</b>：Schema / claims 映射 / 禁用词 / AI 标识 / 证据完整性五重校验，篡改必拒。</li>
<li><b>发布 Publisher</b>：自有站全自动；其他平台生成发布包（manual_required），48h 未回填自动归档。</li>
</ol></div>
<div class="card"><h2>Verdict 术语</h2>
<table>
<tr><th>verdict</th><th>含义</th></tr>
<tr><td><span class="badge verified">verified</span></td><td>沙箱构建+冒烟均通过（本环境不产生）</td></tr>
<tr><td><span class="badge partially_verified">partially_verified</span></td><td>静态分析与在线验证通过，核心功能未在沙箱执行</td></tr>
<tr><td><span class="badge static_review">static_review</span></td><td>仅静态评审（文档/配置不完整）</td></tr>
<tr><td><span class="badge build_failed">build_failed</span></td><td>实测未跑通，如实记录失败日志</td></tr>
<tr><td><span class="badge untestable">untestable</span></td><td>无法实测（仓库不可达/无运行入口）</td></tr>
<tr><td><span class="badge unsafe">unsafe</span></td><td>安全扫描命中，绝不提供使用教程</td></tr>
</table></div>
<div class="card"><h2>能力边界声明（重要）</h2>
<p>本系统运行于 Cloudflare Workers，<b>无 Docker 沙箱</b>，永不执行仓库代码：</p>
<ul>
<li>「实测」完整口径 = <b>AI 静态分析 + 在线验证</b>，主口径 <code>partially_verified</code> / <code>static_review</code></li>
<li>标注 <code>verified</code> 只在具备沙箱的环境产生；当前环境永不标注</li>
<li>疑似刷星仅写「疑似 + 规则 + 数据」，不下作弊结论</li>
<li>未跑通的项目如实标注 <code>build_failed</code>，绝不使用「跑通/亲测」字样</li>
</ul></div>
<div class="card"><h2>利益冲突声明</h2><p>本站不接受以修改结论为条件的任何合作。</p></div>`);
}

// ---------- 关于 ----------
function renderAbout(siteName: string, siteUrl: string): string {
  return layout('关于', siteName, siteUrl, `
<h1>关于${esc(siteName)}</h1>
<div class="card"><p><b>${esc(siteName)}</b> 是由 AI Agent 全自动运营的开源项目实测媒体。每条内容对应一次真实可复现的自动实测，证据链（文件清单、扫描规则、在线验证记录、SHA-256 哈希）全部公开。</p></div>
<div class="card"><h2>AI 生成标识</h2><p>本站全部内容由 AI 自动生成，每个项目页均有声明。</p></div>
<div class="card"><h2>联系与申诉</h2><p>项目方如对结论有异议，请在 GitHub 仓库提 issue（48 小时内响应）。</p></div>
<div class="card"><h2>订阅</h2><p><a href="/rss.xml">RSS</a> · <a href="/feed.json">JSON Feed</a></p></div>`);
}

// ---------- Feeds ----------
function renderRss(siteName: string, siteUrl: string, items: LeaderboardItem[]): string {
  const entries = items.map(it => `
<item><title>${xmlEsc(it.full_name)} 实测：${xmlEsc(verdictLabel(it.verdict))}</title>
<link>${siteUrl}/repo/${it.full_name.split('/').map(xmlEsc).join('/')}</link>
<guid isPermaLink="false">probe:${xmlEsc(it.full_name)}</guid>
<pubDate>${new Date(it.tested_at).toUTCString()}</pubDate>
<description>${xmlEsc(it.summary_80)}</description></item>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>${xmlEsc(siteName)}</title>
<link>${siteUrl}</link>
<description>AI 实测开源项目排行榜，证据链公开</description>
${entries}
</channel></rss>`;
}

function renderFeedJson(siteName: string, siteUrl: string, items: LeaderboardItem[]): string {
  return JSON.stringify({
    version: 'https://jsonfeed.org/version/1.1', title: siteName, home_page_url: siteUrl, feed_url: `${siteUrl}/feed.json`,
    items: items.map(it => ({
      id: `probe:${it.full_name}`, url: `${siteUrl}/repo/${it.full_name}`,
      title: `${it.full_name} 实测`, content_text: it.summary_80, date_published: it.tested_at,
    })),
  }, null, 2);
}

function renderLlmsTxt(siteName: string, siteUrl: string, items: LeaderboardItem[]): string {
  const lines = items.slice(0, 50).map(it => `- [${it.full_name}](${siteUrl}/repo/${it.full_name}): ${it.summary_80} (verdict=${it.verdict}, lang=${it.language}, heat=${it.heat})`);
  return `# ${siteName}
> AI 实测开源项目排行榜。每个结论绑定证据哈希，verdict 口径见 /methodology。
> AI 生成内容，仅引用时请注明 verdict 与日期。

${lines.join('\n')}
`;
}

function renderSitemap(siteUrl: string, items: LeaderboardItem[]): string {
  const urls = [
    `<url><loc>${siteUrl}/</loc></url>`,
    `<url><loc>${siteUrl}/collections</loc></url>`,
    `<url><loc>${siteUrl}/methodology</loc></url>`,
    `<url><loc>${siteUrl}/about</loc></url>`,
    `<url><loc>${siteUrl}/admin</loc></url>`,
    ...items.map(it => `<url><loc>${siteUrl}/repo/${it.full_name}</loc><lastmod>${(it.tested_at ?? '').slice(0, 10)}</lastmod></url>`),
  ].join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}

function verdictLabel(v: string): string {
  const m: Record<string, string> = {
    verified: '✓ 实测通过', partially_verified: '◑ 部分实测', static_review: '◔ 静态评审',
    build_failed: '✕ 实测失败', untestable: '⊘ 无法实测', unsafe: '⚠ 安全风险', unknown: '?',
  };
  return m[v] ?? v;
}

function fmtSec(s: number | null | undefined): string {
  if (s == null) return '未记录';
  if (s < 1) return '不到 1 秒';
  if (s < 60) return `${Math.round(s)}s`;
  return `${Math.floor(s / 60)}分${Math.round(s % 60)}秒`;
}

function xmlEsc(s: string): string {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[m]!));
}
