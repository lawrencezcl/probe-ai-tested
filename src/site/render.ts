// 站点渲染层 v2：排行榜 / 分类 / 大屏 / 详情
import type { Env } from '../types.ts';
import type { LeaderboardItem, SiteStats, DashboardData } from './queries.ts';

export type SitePage = 'home' | 'repo' | 'collections' | 'collection' | 'methodology' | 'about' | 'admin' | 'weekly' | 'rss' | 'feed.json' | 'llms.txt' | 'sitemap';

export interface HomeData { lb: { items: LeaderboardItem[]; total: number }; stats: SiteStats; langFacets: Array<{ language: string; count: number }>; topicFacets: Array<{ topic: string; count: number }>; period: string; searchQuery?: string; }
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
    case 'weekly': return renderWeekly(siteName, siteUrl, data);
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
.hero{display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap;background:linear-gradient(160deg,var(--card2),var(--card));border:1px solid var(--line);border-radius:14px;padding:1.1rem 1.3rem}
.searchbox{padding:.55rem .9rem;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--fg);font-size:.92rem;min-width:220px}
.searchbox:focus{outline:none;border-color:var(--accent)}
.tabbar{display:flex;align-items:center;gap:.3rem;flex-wrap:wrap;margin:1rem 0}
.tab{padding:.35rem 1rem;border-radius:9px 9px 0 0;border:1px solid transparent;color:var(--muted);font-size:.92rem;text-decoration:none}
.tab.on{color:var(--accent);border-color:var(--line);border-bottom:2px solid var(--accent);background:var(--card)}
.tab:hover{color:var(--accent);text-decoration:none}
.rankbox{min-width:44px;display:flex;justify-content:center}
.rank{display:inline-flex;align-items:center;justify-content:center;min-width:30px;height:30px;border-radius:8px;font-weight:800;font-size:.95rem;background:var(--card2);color:var(--muted)}
.repo-head{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;flex-wrap:wrap;margin-top:.5rem}
.avatar{width:46px;height:46px;border-radius:10px;background:linear-gradient(135deg,rgba(56,189,248,.25),rgba(129,140,248,.25));border:1px solid var(--line);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:.95rem;color:var(--accent);flex-shrink:0}
.verdict-badge{padding:.45rem 1rem;border-radius:11px;font-weight:700;font-size:1rem;white-space:nowrap}
.verdict-badge.verified,.verdict-badge.partially_verified{background:rgba(74,222,128,.14);color:var(--ok);border:1px solid rgba(74,222,128,.3)}
.verdict-badge.build_failed,.verdict-badge.unsafe{background:rgba(248,113,113,.14);color:var(--bad);border:1px solid rgba(248,113,113,.3)}
.verdict-badge.untestable,.verdict-badge.static_review{background:rgba(251,191,36,.14);color:var(--warn);border:1px solid rgba(251,191,36,.3)}
.summary-box{background:var(--card2);border-left:3px solid var(--accent);border-radius:0 10px 10px 0;padding:.9rem 1.1rem;font-size:1rem;margin:.8rem 0}
.ld-grid{display:grid;grid-template-columns:1fr;gap:.75rem;margin:.9rem 0}
@media(min-width:720px){.ld-grid{grid-template-columns:1fr 1fr}}
.ld-col{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:1rem 1.15rem}
.ld-col h2{font-size:.95rem;margin:0 0 .5rem;color:var(--muted);letter-spacing:.02em}
.ld-col.likes{border-top:3px solid var(--ok)}
.ld-col.dislikes{border-top:3px solid var(--bad)}
.ld-col ul{margin:0;padding-left:1.1rem;font-size:.92rem;line-height:1.9}
.ev-item{border:1px solid var(--line);border-radius:9px;margin:.4rem 0;background:var(--bg)}
.ev-item summary{display:flex;gap:.8rem;align-items:center;padding:.55rem .9rem;cursor:pointer;list-style:none}
.ev-item summary::-webkit-details-marker{display:none}
.ev-item summary .muted{margin-left:auto}
.ev-body{padding:.6rem .9rem;border-top:1px solid var(--line);font-size:.85rem;color:var(--muted)}
.cta-row{display:flex;gap:.7rem;flex-wrap:wrap;margin:1.2rem 0 .6rem}
.ai-note{font-size:.8rem;color:var(--muted);border-top:1px dashed var(--line);padding-top:.8rem;margin-top:1rem}
.weekly-item{display:flex;align-items:center;gap:1rem;padding:.85rem 1rem;border-bottom:1px solid var(--line)}
.failed-card{border-left:3px solid var(--bad)}
.faq-item summary{cursor:pointer}
nav a[href="/weekly"]{color:var(--accent)}
</style>
</head>
<body>
<header><div class="wrap">
<a class="logo" href="/"><span class="dot"></span>🔬 ${esc(siteName)}</a>
<nav>
${nav('/', 'home', '今日榜')}
${nav('/weekly', 'weekly', '周报')}
${nav('/collections', 'collections', '分类')}
${nav('/methodology', 'methodology', '方法论')}
${nav('/admin', 'admin', '大屏')}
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

// ---------- 首页：TrendShift 式（日增量 + SVG 奖牌 + 时间窗 tab） ----------
function medalSvg(rank: number): string {
  if (rank === 1) return `<svg viewBox="0 0 29 46" width="29" height="46" aria-label="第1名"><defs><linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FBE48E"/><stop offset=".5" stop-color="#EFC247"/><stop offset="1" stop-color="#C28E26"/></linearGradient></defs><polygon points="25,22 35.4,28 35.4,40 25,46 14.6,40 14.6,28" transform="translate(-11,-6)" fill="url(#g1)" stroke="#A6781A"/><circle cx="14" cy="28" r="10" fill="url(#g1)" stroke="#A6781A"/><text x="14" y="33" text-anchor="middle" font-size="13" font-weight="800" fill="#5A3D05" font-family="Arial">1</text></svg>`;
  if (rank === 2) return `<svg viewBox="0 0 29 46" width="29" height="46" aria-label="第2名"><defs><linearGradient id="g2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2e8f0"/><stop offset=".5" stop-color="#cbd5e1"/><stop offset="1" stop-color="#94a3b8"/></linearGradient></defs><polygon points="25,22 35.4,28 35.4,40 25,46 14.6,40 14.6,28" transform="translate(-11,-6)" fill="url(#g2)" stroke="#64748b"/><circle cx="14" cy="28" r="10" fill="url(#g2)" stroke="#64748b"/><text x="14" y="33" text-anchor="middle" font-size="13" font-weight="800" fill="#1e293b" font-family="Arial">2</text></svg>`;
  if (rank === 3) return `<svg viewBox="0 0 29 46" width="29" height="46" aria-label="第3名"><defs><linearGradient id="g3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fdba74"/><stop offset=".5" stop-color="#f59e0b"/><stop offset="1" stop-color="#d97706"/></linearGradient></defs><polygon points="25,22 35.4,28 35.4,40 25,46 14.6,40 14.6,28" transform="translate(-11,-6)" fill="url(#g3)" stroke="#92400e"/><circle cx="14" cy="28" r="10" fill="url(#g3)" stroke="#92400e"/><text x="14" y="33" text-anchor="middle" font-size="13" font-weight="800" fill="#431407" font-family="Arial">3</text></svg>`;
  return `<span class="rank">${rank}</span>`;
}

function renderHome(siteName: string, siteUrl: string, d: HomeData): string {
  const items = d.lb.items;
  const isDay = d.period === 'day';
  const periods: Array<[string, string]> = [['day', '今日'], ['week', '本周'], ['month', '本月'], ['all', '总榜']];
  const periodTabs = periods.map(([k, label]) => `<a class="tab ${d.period === k ? 'on' : ''}" href="/?period=${k}">${label}</a>`).join('');
  const langChips = (d.langFacets ?? []).slice(0, 12).map(l =>
    `<a class="chip" href="/collections/lang:${esc(l.language.toLowerCase())}">${esc(l.language)} <b>${l.count}</b></a>`).join('');
  const topicChips = (d.topicFacets ?? []).slice(0, 16).map(t =>
    `<a class="chip" href="/collections/topic:${esc(t.topic)}">#${esc(t.topic)} <b>${t.count}</b></a>`).join('');

  const today = new Date().toISOString().slice(0, 10);
  const rows = items.map(it => {
    const [owner, name] = it.full_name.split('/');
    const right = isDay
      ? `<div class="leader-heat"><div class="h">+${esc(String(it.velocity))}</div><div class="s">今日新增 Star</div></div>`
      : `<div class="leader-heat"><div class="h">${esc(String(it.heat))}</div><div class="s">热度</div></div>`;
    const rankEl = isDay ? medalSvg(it.rank!) : (it.rank! <= 3 ? medalSvg(it.rank!) : `<span class="rank">${it.rank}</span>`);
    return `<div class="leader-row">
<div class="rankbox">${rankEl}</div>
<div class="leader-main">
  <div class="leader-title"><a href="/repo/${esc(owner)}/${esc(name)}">${esc(name)}</a>
    <span class="muted" style="font-weight:400;font-size:.82rem">${esc(owner)}</span>
    <span class="badge ${esc(it.verdict)}">${verdictLabel(it.verdict)}</span>
    <span class="langpill">${esc(it.language)}</span>
  </div>
  <div class="leader-sum">${esc(it.summary_80 || it.description || '')}</div>
  <div class="leader-meta">⭐ ${esc(String(it.stars ?? 0))} · 实测于 ${esc((it.tested_at ?? '').slice(0, 10))}</div>
</div>
${right}
</div>`;
  }).join('');

  const empty = items.length === 0 ? `<div class="empty">该周期暂无已实测项目。Scout 每小时抓取新热点，稍后再看。</div>` : '';

  return layout(isDay ? '今日实测榜' : 'AI 实测开源项目排行榜', siteName, siteUrl, `
<div class="hero">
  <div>
    <h1 style="margin:0">AI 每天替你实测 GitHub 上正在起飞的开源项目</h1>
    <p class="muted" style="margin:.3rem 0 0">每个结论都带可核验的证据链 · 不跑通不标注</p>
  </div>
  <form action="/" method="get" style="flex-shrink:0">
    <input name="q" placeholder="搜索项目 / 语言 / 主题" class="searchbox" value="${esc(String(d.searchQuery ?? ''))}">
  </form>
</div>

<div class="statgrid" style="margin-top:1rem">
<div class="stat"><div class="num">${d.stats.repos_total}</div><div class="label">发现仓库</div></div>
<div class="stat"><div class="num">${d.stats.published}</div><div class="label">已实测发布</div></div>
<div class="stat"><div class="num">${d.stats.evidence_total}</div><div class="label">证据包</div></div>
<div class="stat"><div class="num">${d.stats.blocked}</div><div class="label">安全拦截</div></div>
</div>

<div class="tabbar">
${periodTabs}
<span class="muted" style="margin-left:auto">Today (UTC) · ${today} · 榜单共 ${d.lb.total} 条</span>
</div>

<div class="card" style="padding:.4rem .4rem 0">
${rows}${empty}
</div>

<div class="grid2" style="margin-top:1.2rem">
<div class="card"><h2>💻 按语言分类</h2>${langChips || '<span class="muted">暂无</span>'}</div>
<div class="card"><h2>🏷️ 按主题分类</h2>${topicChips || '<span class="muted">暂无</span>'}</div>
</div>
<div style="text-align:center;margin-top:1.4rem">
<a class="btn" href="/weekly">📬 查看本周实测周报</a>
<a class="btn" href="/methodology" style="margin-left:.5rem">我们怎么实测的？</a>
</div>`, { activeNav: 'home', wide: true });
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

// ---------- 项目页：console.dev 式（喜欢/不喜欢 + 证据展开 + Last reviewed） ----------
function renderRepo(siteName: string, siteUrl: string, data: any): string {
  const d = data;
  const [owner, name] = String(d.repo.full_name).split('/');
  const likes = (d.like_dislike?.likes ?? []) as string[];
  const dislikes = (d.like_dislike?.dislikes ?? []) as string[];
  const likeItems = likes.map(l => `<li>${esc(l)}</li>`).join('');
  const dislikeItems = dislikes.map(l => `<li>${esc(l)}</li>`).join('');
  const evidenceRows = (d.evidence ?? []).map((e: any, i: number) => `
<details class="ev-item"><summary><code>${esc(e.kind)}</code><span class="muted" style="font-family:ui-monospace,monospace">sha256:${esc(e.sha256.slice(0, 16))}…</span><span class="muted">点击展开</span></summary>
<div class="ev-body" data-ev-uri="${esc(e.uri)}">证据已存档（AI 生成的扫描与验证记录），完整哈希：<code>${esc(e.sha256)}</code></div>
</details>`).join('');
  const faq = (d.faq ?? []).map((f: any) => `<details class="card faq-item"><summary><b>${esc(f.q)}</b></summary><p style="margin:.5rem 0 0">${esc(f.a)}</p></details>`).join('');
  const schema = `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'TechArticle', headline: d.titles_site, datePublished: d.tested_at,
    author: { '@type': 'Organization', name: siteName }, about: d.repo?.full_name,
  })}</script>`;
  const avatar = String(name).slice(0, 2).toLowerCase();
  return layout(d.titles_site ?? d.repo?.full_name, siteName, siteUrl, `
<article>
<div class="repo-head">
<div style="display:flex;align-items:center;gap:.8rem;min-width:0">
<div class="avatar">${esc(avatar)}</div>
<div style="min-width:0">
<h1 style="margin:0;font-size:1.3rem">${esc(name)} <span class="muted" style="font-weight:400;font-size:.95rem">${esc(owner)}</span></h1>
<p class="muted" style="margin:.15rem 0 0">${esc(d.repo.language)} · ⭐ ${esc(String(d.repo.stars))} Stars · Last reviewed ${esc((d.tested_at ?? '').slice(0, 10))}</p>
</div>
</div>
<div class="verdict-badge ${esc(d.verdict)}">${verdictLabel(d.verdict)}</div>
</div>
<p class="muted" style="margin:.8rem 0">${esc(d.repo.description ?? '')}</p>

<div class="summary-box">${esc(d.summary_80)}</div>

<div class="ld-grid">
<div class="ld-col likes">
<h2>▲ 我们喜欢的</h2>
<ul>${likeItems || '<li class="muted">（未发现突出优点）</li>'}</ul>
</div>
<div class="ld-col dislikes">
<h2>▼ 我们不喜欢的</h2>
<ul>${dislikeItems || '<li class="muted">（未发现明显缺点）</li>'}</ul>
</div>
</div>

<div class="statgrid" style="margin-top:1rem">
<div class="stat"><div class="num">${esc(fmtSec(d.build_seconds))}</div><div class="label">构建耗时</div></div>
<div class="stat"><div class="num">${esc(String(d.files_scanned))}</div><div class="label">扫描文件</div></div>
<div class="stat"><div class="num">${esc(String((d.online_checks ?? []).filter((o: any) => o.status === 'pass').length))}/${esc(String((d.online_checks ?? []).length))}</div><div class="label">在线验证通过</div></div>
<div class="stat"><div class="num">${esc(String((d.evidence ?? []).length))}</div><div class="label">证据包</div></div>
</div>

<div class="card">
<h2>🧾 证据链（全部 SHA-256 存档，可核验）</h2>
${evidenceRows || '<p class="muted">（untestable 项目无证据包）</p>'}
</div>

<details class="card"><summary><b>📄 完整实测报告</b></summary>
<pre style="white-space:pre-wrap;margin:.5rem 0 0">${esc(d.article_markdown)}</pre>
</details>

${faq}

<div class="cta-row">
<a href="${esc(d.repo.url)}" rel="noopener nofollow" class="btn">前往 GitHub 仓库 ↗</a>
<a href="/collections/lang:${esc(String(d.repo.language).toLowerCase())}" class="btn">查看更多 ${esc(d.repo.language)} 项目</a>
</div>
<p class="ai-note">本文由 AI（Probe 流水线）生成于 ${esc((d.tested_at ?? '').slice(0, 10))}，结论绑定证据哈希，实测口径见<a href="/methodology">方法论</a>。对结论有异议？<a href="${esc(d.repo.url)}/issues" rel="noopener nofollow">在仓库提 issue</a>，48 小时内响应。</p>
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

// ---------- 周报（console.dev 周四节奏） ----------
function renderWeekly(siteName: string, siteUrl: string, w: any): string {
  const topItems = (w.top_items ?? []).map((it: any, i: number) => {
    const [owner, name] = it.full_name.split('/');
    return `<div class="weekly-item">
<div class="rankbox">${medalSvg(i + 1)}</div>
<div class="leader-main">
  <div class="leader-title"><a href="/repo/${esc(owner)}/${esc(name)}">${esc(name)}</a>
    <span class="muted" style="font-weight:400;font-size:.82rem">${esc(owner)}</span>
    <span class="badge ${esc(it.verdict)}">${verdictLabel(it.verdict)}</span>
  </div>
  <div class="leader-sum">${esc(it.summary_80 || '')}</div>
</div>
<div class="leader-heat"><div class="h">${esc(String(it.heat))}</div><div class="s">热度</div></div>
</div>`;
  }).join('');
  const failed = w.failed_pick ? `
<div class="card failed-card">
<h2>✕ 本周失败案例（如实公开）</h2>
<p style="margin:.3rem 0"><b>${esc(w.failed_pick.full_name)}</b> <span class="badge ${esc(w.failed_pick.verdict)}">${verdictLabel(w.failed_pick.verdict)}</span></p>
<p class="muted" style="margin:.3rem 0">${esc(w.failed_pick.reason || '仓库不可达或无运行入口，无法完成实测。如实标注，不美化。')}</p>
</div>` : '';
  const verdictChips = (w.stats?.verdicts ?? []).map((v: any) => `<span class="chip on">${verdictLabel(v.verdict)} ${v.count}</span>`).join('');
  return layout(`本周实测周报 ${w.week}`, siteName, siteUrl, `
<div class="hero">
<div>
<h1 style="margin:0">📬 本周实测周报 · ${esc(w.week)}</h1>
<p class="muted" style="margin:.3rem 0 0">每周四更新 · 本期实测 ${w.stats?.published ?? 0} 个项目，拦截 ${w.stats?.blocked ?? 0} 个可疑仓库</p>
</div>
</div>

<div class="statgrid">
<div class="stat"><div class="num">${w.stats?.new_repos ?? 0}</div><div class="label">本周新发现仓库</div></div>
<div class="stat"><div class="num">${w.stats?.published ?? 0}</div><div class="label">完成实测</div></div>
<div class="stat"><div class="num">${w.stats?.blocked ?? 0}</div><div class="label">安全拦截</div></div>
</div>

<h2>🏆 本周 Top 5 实测</h2>
<div class="card" style="padding:.4rem .4rem 0">${topItems || '<div class="empty">本周暂无实测产出</div>'}</div>
${failed}
<h2 style="margin-top:1.2rem">本周结论分布</h2>
<div class="card">${verdictChips || '<span class="muted">本周无结论</span>'}</div>
<div style="text-align:center;margin:1.4rem 0">
<a class="btn" href="/">查看完整榜单 →</a>
<a class="btn" href="/rss.xml" style="margin-left:.5rem">订阅 RSS</a>
</div>`, { activeNav: 'weekly', wide: true });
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
    `<url><loc>${siteUrl}/weekly</loc></url>`,
    `<url><loc>${siteUrl}/collections</loc></url>`,
    `<url><loc>${siteUrl}/methodology</loc></url>`,
    `<url><loc>${siteUrl}/about</loc></url>`,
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
