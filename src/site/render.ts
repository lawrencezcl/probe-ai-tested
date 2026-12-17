// 站点渲染层：纯函数模板，输出 HTML/XML/JSON/TXT
import type { Env } from '../types.ts';
import type { LeaderboardItem } from './queries.ts';

export type SitePage = 'home' | 'repo' | 'collections' | 'collection' | 'methodology' | 'about' | 'rss' | 'feed.json' | 'llms.txt' | 'sitemap';

export async function renderSite(env: Env, page: SitePage, data: any): Promise<string> {
  const siteName = env.SITE_NAME ?? 'Probe';
  const siteUrl = env.SITE_URL ?? '';
  switch (page) {
    case 'home': return renderHome(siteName, siteUrl, data?.items ?? []);
    case 'repo': return renderRepo(siteName, siteUrl, data);
    case 'collections': return renderCollections(siteName, siteUrl, data);
    case 'collection': return renderCollectionDetail(siteName, siteUrl, data);
    case 'methodology': return renderMethodology(siteName, siteUrl);
    case 'about': return renderAbout(siteName, siteUrl);
    case 'rss': return renderRss(siteName, siteUrl, data?.items ?? []);
    case 'feed.json': return renderFeedJson(siteName, siteUrl, data?.items ?? []);
    case 'llms.txt': return renderLlmsTxt(siteName, siteUrl, data?.items ?? []);
    case 'sitemap': return renderSitemap(siteUrl, data?.items ?? []);
    default: return '<h1>404</h1>';
  }
}

// ---------- 基础布局 ----------
function layout(title: string, siteName: string, siteUrl: string, body: string, extraHead = ''): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | ${esc(siteName)}</title>
<meta name="description" content="AI 实测开源项目：结论与证据，不编造。">
<link rel="alternate" type="application/rss+xml" title="RSS" href="/rss.xml">
${extraHead}
<style>
:root{--bg:#0f172a;--card:#1e293b;--fg:#e2e8f0;--muted:#94a3b8;--accent:#38bdf8;--ok:#4ade80;--warn:#fbbf24;--bad:#f87171}
*{box-sizing:border-box}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;background:var(--bg);color:var(--fg);line-height:1.6}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
.wrap{max-width:860px;margin:0 auto;padding:1rem}
header{border-bottom:1px solid #334155;padding:.8rem 0}
header .wrap{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap}
nav a{margin-left:1rem;color:var(--muted)}
.card{background:var(--card);border-radius:12px;padding:1rem 1.2rem;margin:.8rem 0;border:1px solid #334155}
.badge{display:inline-block;padding:.15rem .6rem;border-radius:99px;font-size:.8rem;font-weight:600}
.badge.verified,.badge.partially_verified{background:#052e16;color:var(--ok)}
.badge.build_failed,.badge.unsafe{background:#450a0a;color:var(--bad)}
.badge.untestable,.badge.static_review{background:#422006;color:var(--warn)}
.muted{color:var(--muted);font-size:.9rem}
table{width:100%;border-collapse:collapse;margin:.5rem 0}
td,th{border:1px solid #334155;padding:.4rem .6rem;text-align:left;font-size:.9rem}
h1{font-size:1.4rem;margin:.4rem 0}h2{font-size:1.15rem}
footer{border-top:1px solid #334155;margin-top:2rem;padding:1rem 0;color:var(--muted);font-size:.85rem}
.grid{display:grid;grid-template-columns:1fr;gap:.6rem}
@media(min-width:640px){.grid{grid-template-columns:1fr 1fr}}
code,pre{background:#0b1220;border-radius:6px;padding:.1rem .4rem;font-size:.9rem}
pre{padding:.8rem;overflow:auto}
</style>
</head>
<body>
<header><div class="wrap">
<a href="/" style="font-weight:800;font-size:1.1rem;color:var(--fg)">🔬 ${esc(siteName)}</a>
<nav><a href="/">榜单</a><a href="/collections">清单</a><a href="/methodology">方法论</a><a href="/about">关于</a><a href="/rss.xml">RSS</a></nav>
</div></header>
<main class="wrap">
${body}
</main>
<footer><div class="wrap">
<p>本站全部内容由 AI 自动生成并标注，实测环境：Cloudflare Workers（静态分析 + 在线验证，无 Docker 沙箱）。<br>
数据与结论均绑定证据哈希，可复核。AI 生成内容标识：每个项目页底部均有说明。<a href="/methodology">查看方法论与能力边界</a>。</p>
<p><a href="/api/v1/leaderboard">JSON API</a> · <a href="/llms.txt">llms.txt</a> · <a href="/sitemap.xml">Sitemap</a> · <a href="/feed.json">JSON Feed</a></p>
</div></footer>
<script>
(function(){var p=location.pathname;var s=localStorage.getItem('probe_sid')||Math.random().toString(36).slice(2);localStorage.setItem('probe_sid',s);
var u=new URL(location.href);var img=new Image();img.src='/collect.gif?event=page_view&path='+encodeURIComponent(p)+'&utm_source='+encodeURIComponent(u.searchParams.get('utm_source')||'')+'&session_id='+s+'&content_id='+encodeURIComponent(document.body.dataset.contentId||'');})();
</script>
</body>
</html>`;
}

function esc(s: string): string {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]!));
}

// ---------- 首页 ----------
function renderHome(siteName: string, siteUrl: string, items: LeaderboardItem[]): string {
  const cards = items.map(it => {
    const [owner, name] = it.full_name.split('/');
    return `<div class="card" data-content-id="${esc(it.full_name)}">
<div style="display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap">
<a href="/repo/${esc(owner)}/${esc(name)}" style="font-weight:700;font-size:1.05rem">${esc(it.full_name)}</a>
<span class="badge ${esc(it.verdict)}">${verdictLabel(it.verdict)}</span>
</div>
<p class="muted" style="margin:.4rem 0">${esc(it.summary_80)}</p>
<p class="muted">🔥 热度 ${esc(String(it.heat))} · 更新 ${esc(it.tested_at.slice(0, 10))}</p>
</div>`;
  }).join('');
  const empty = items.length === 0 ? '<div class="card"><p>暂无已实测项目。等待下一轮 Scout 调度（每小时）。</p></div>' : '';
  const schema = `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'WebSite', name: siteName, url: siteUrl,
  })}</script>`;
  return layout('AI 实测开源项目榜单', siteName, siteUrl, `
<h1>今日 AI 实测榜</h1>
<p class="muted">每条内容对应一次真实可复现的自动实测，证据链公开。</p>
<div class="grid">${cards}${empty}</div>
${schema}`);
}

// ---------- 项目页 ----------
function renderRepo(siteName: string, siteUrl: string, data: any): string {
  const d = data;
  const evList = (d.evidence ?? []).map((e: any) => `<li><code>${esc(e.kind)}</code> <span class="muted">sha256:${esc(e.sha256.slice(0, 12))}…</span></li>`).join('');
  const claimsRows = (d.claims ?? []).map((c: any) => `<tr><td>${esc(c.text)}</td><td><code>${esc(c.field)}</code></td><td>${c.source === 'evidence' ? '证据' : '仓库元数据'}</td></tr>`).join('');
  const onlineRows = (d.online_checks ?? []).map((o: any) => `<tr><td>${esc(o.name)}</td><td>${o.status === 'pass' ? '✅' : o.status === 'fail' ? '❌' : '⏭️'} ${esc(o.detail ?? '')}</td></tr>`).join('');
  const faq = (d.faq ?? []).map((f: any) => `<div class="card"><h2>${esc(f.q)}</h2><p>${esc(f.a)}</p></div>`).join('');
  const schema = `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: d.titles_site,
    datePublished: d.tested_at,
    author: { '@type': 'Organization', name: siteName },
    about: d.repo?.full_name,
  })}</script>`;
  return layout(d.titles_site ?? d.repo?.full_name, siteName, siteUrl, `
<article data-content-id="${esc(d.repo?.full_name ?? '')}">
<h1>${esc(d.titles_site ?? d.repo.full_name)}</h1>
<div style="display:flex;gap:.5rem;flex-wrap:wrap;align-items:center">
<span class="badge ${esc(d.verdict)}">${verdictLabel(d.verdict)}</span>
<span class="muted">${esc(d.repo.language)} · ⭐ ${esc(String(d.repo.stars))}</span>
</div>
<p style="font-size:1.05rem">${esc(d.summary_80)}</p>

<div class="card">
<h2>证据摘要</h2>
<table><tr><th>项目</th><th>数值</th></tr>
<tr><td>构建耗时</td><td>${esc(fmtSec(d.build_seconds))}</td></tr>
<tr><td>验证耗时</td><td>${esc(fmtSec(d.run_seconds))}</td></tr>
<tr><td>静态扫描文件</td><td>${esc(String(d.files_scanned))} 个</td></tr></table>
${onlineRows ? `<h2>在线验证</h2><table><tr><th>检查</th><th>结果</th></tr>${onlineRows}</table>` : ''}
</div>

<div class="card"><h2>正文</h2>
<pre style="white-space:pre-wrap;background:#0b1220">${esc(d.article_markdown)}</pre>
</div>

<div class="card"><h2>事实断言（Claims）</h2>
<table><tr><th>断言</th><th>来源字段</th><th>类型</th></tr>${claimsRows}</table>
</div>

<div class="card"><h2>证据包</h2><ul>${evList || '<li class="muted">（untestable 项目无证据包）</li>'}</ul>
<p class="muted">最后更新：${esc(String(d.tested_at))}</p></div>

${faq}
<p><a href="${esc(d.repo.url)}" rel="noopener nofollow">前往 GitHub 仓库 ↗</a></p>
</article>
${schema}`);
}

// ---------- 清单页 ----------
function renderCollections(siteName: string, siteUrl: string, data: any): string {
  const slugs = (data?.slugs ?? []) as string[];
  const list = slugs.map(s => `<div class="card"><a href="/collections/${esc(s)}" style="font-weight:700">${esc(slugTitle(s))}</a><p class="muted">按热度与实测得分自动重排，每周更新。</p></div>`).join('');
  const schema = `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'ItemList', name: '实测清单' })}</script>`;
  return layout('实测清单', siteName, siteUrl, `<h1>常青清单</h1>${list || '<div class="card">暂无清单，等待每周重建任务。</div>'}${schema}`);
}

function renderCollectionDetail(siteName: string, siteUrl: string, data: any): string {
  const rows = (data?.items ?? []).map((i: any) => {
    const b = i.bundle;
    return `<tr><td>${esc(String(i.rank))}</td><td><a href="/repo/${esc(b.repo.full_name)}">${esc(b.repo.full_name)}</a></td><td><span class="badge ${esc(b.verdict)}">${verdictLabel(b.verdict)}</span></td><td class="muted">${esc(b.summary_80.slice(0, 60))}…</td></tr>`;
  }).join('');
  const schema = `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'ItemList', name: slugTitle(data?.slug ?? ''),
    itemListElement: (data?.items ?? []).slice(0, 20).map((i: any, idx: number) => ({ '@type': 'ListItem', position: idx + 1, name: i.bundle.repo.full_name })),
  })}</script>`;
  return layout(slugTitle(data?.slug ?? ''), siteName, siteUrl, `<h1>${esc(slugTitle(data?.slug ?? ''))}</h1>
<p class="muted">排序依据：热度 + 实测结论。每月自动重排。</p>
<table><tr><th>#</th><th>项目</th><th>结论</th><th>一句话</th></tr>${rows}</table>${schema}`);
}

// ---------- 方法论 ----------
function renderMethodology(siteName: string, siteUrl: string): string {
  return layout('方法论与能力边界', siteName, siteUrl, `
<h1>我们怎么实测</h1>
<div class="card"><h2>实测流程</h2>
<ol>
<li><b>发现</b>：每小时扫描 GitHub 近 7 天新建且 Star ≥ 80 的仓库（双信号源：Search API + Trending 降级）。</li>
<li><b>安全预检</b>：拉取 package.json / Dockerfile / README / 安装脚本，规则扫描（curl|sh、反向 shell、挖矿特征、云元数据探测等）。命中危险特征 → 拒绝实测。</li>
<li><b>实测（Lab）</b>：静态分析 + 在线验证（仓库可达性、文档完整性、构建配置解析）。</li>
<li><b>内容生成</b>：模板引擎从证据字段确定性生成，每个数字绑定证据编号。</li>
<li><b>事实门禁（FactGate）</b>：JSON Schema、claims 映射、禁用词、AI 标识、证据完整性五重校验。</li>
<li><b>发布</b>：自有站全自动；其他平台生成发布包（含 AI 声明），状态 manual_required。</li>
</ol></div>
<div class="card"><h2>Verdict 定义</h2>
<table>
<tr><th>verdict</th><th>含义</th></tr>
<tr><td><span class="badge verified">verified</span></td><td>构建+冒烟均通过（沙箱口径）</td></tr>
<tr><td><span class="badge partially_verified">partially_verified</span></td><td>静态分析与在线验证通过，核心功能未在沙箱执行</td></tr>
<tr><td><span class="badge static_review">static_review</span></td><td>仅静态评审（文档/配置不完整）</td></tr>
<tr><td><span class="badge build_failed">build_failed</span></td><td>实测未跑通，如实记录失败日志</td></tr>
<tr><td><span class="badge untestable">untestable</span></td><td>无法实测（仓库不可达/无运行入口）</td></tr>
<tr><td><span class="badge unsafe">unsafe</span></td><td>安全扫描命中，绝不提供使用教程</td></tr>
</table></div>
<div class="card"><h2>能力边界声明（重要）</h2>
<p>本系统运行于 Cloudflare Workers，<b>无 Docker 沙箱</b>，不会执行任何仓库代码。因此：</p>
<ul>
<li>本站「实测」的完整口径是：<b>AI 静态分析 + 在线验证</b>，verdict 主口径为 <code>partially_verified</code> / <code>static_review</code>。</li>
<li>标注 <code>verified</code> 的内容只在具备沙箱的环境产生；当前环境永不标注。</li>
<li>疑似刷星仅写「疑似 + 规则 + 数据」，不下作弊结论，提供申诉入口（见关于页）。</li>
<li>未跑通的项目如实标注 <code>build_failed</code>，绝不使用「跑通/亲测」字样。</li>
</ul></div>
<div class="card"><h2>利益冲突声明</h2><p>本站不接受以修改结论为条件的任何合作。评测中立，结论只来自证据。</p></div>`);
}

// ---------- 关于 ----------
function renderAbout(siteName: string, siteUrl: string): string {
  return layout('关于', siteName, siteUrl, `
<h1>关于${esc(siteName)}</h1>
<div class="card"><p><b>${esc(siteName)}</b> 是一个由 AI Agent 全自动运营的开源项目实测媒体。</p>
<p>每条内容对应一次真实、可复现的自动实测，证据链（文件清单、扫描规则、在线验证记录、哈希）全部公开。</p></div>
<div class="card"><h2>AI 生成标识</h2><p>本站全部内容（文字、页面、视频脚本）由 AI 自动生成，按各平台规则勾选 AI 声明。</p></div>
<div class="card"><h2>联系与申诉</h2>
<p>项目方如对评测结论有异议，请邮件联系（48 小时内响应）：从仓库页点击「原文仓库」获取维护者邮箱，或在 GitHub 提 issue。</p></div>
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
<description>AI 实测开源项目，证据链公开</description>
${entries}
</channel></rss>`;
}

function renderFeedJson(siteName: string, siteUrl: string, items: LeaderboardItem[]): string {
  return JSON.stringify({
    version: 'https://jsonfeed.org/version/1.1',
    title: siteName, home_page_url: siteUrl, feed_url: `${siteUrl}/feed.json`,
    items: items.map(it => ({
      id: `probe:${it.full_name}`, url: `${siteUrl}/repo/${it.full_name}`,
      title: `${it.full_name} 实测`, content_text: it.summary_80, date_published: it.tested_at,
    })),
  }, null, 2);
}

function renderLlmsTxt(siteName: string, siteUrl: string, items: LeaderboardItem[]): string {
  const lines = items.slice(0, 30).map(it => `- [${it.full_name}](${siteUrl}/repo/${it.full_name}): ${it.summary_80} (verdict=${it.verdict}, tested=${it.tested_at.slice(0, 10)})`);
  return `# ${siteName}
> AI 实测开源项目站点。每个结论绑定证据哈希，verdict 口径见 /methodology。
> AI 生成内容，仅引用时请注明 verdict 与日期。

${lines.join('\n')}
`;
}

function renderSitemap(siteUrl: string, items: LeaderboardItem[]): string {
  const urls = [
    `<url><loc>${siteUrl}/</loc></url>`,
    `<url><loc>${siteUrl}/methodology</loc></url>`,
    `<url><loc>${siteUrl}/about</loc></url>`,
    `<url><loc>${siteUrl}/collections</loc></url>`,
    ...items.map(it => `<url><loc>${siteUrl}/repo/${it.full_name}</loc><lastmod>${it.tested_at.slice(0, 10)}</lastmod></url>`),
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
  if (s < 60) return `${Math.round(s)} 秒`;
  return `${Math.floor(s / 60)} 分 ${Math.round(s % 60)} 秒`;
}

function slugTitle(slug: string): string {
  return slug.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function xmlEsc(s: string): string {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[m]!));
}
