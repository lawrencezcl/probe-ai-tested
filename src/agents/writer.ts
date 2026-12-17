// WriterAgent 模板引擎（FR-05，PRD 方案 A 骨架）：从证据包确定性生成 Content Bundle
// 所有数字全部来自 evidence/lab_run/repo_snapshot 字段，claims 100% 可回溯。
import type { ContentBundle, Env, Verdict } from '../types.ts';
import { uuid } from '../types.ts';
import { run, one, all } from '../lib/db.ts';

export interface LabFacts {
  repo_full_name: string; repo_url: string; stars_at_test: number; language: string;
  verdict: Verdict; build_seconds: number | null; run_seconds: number | null; exit_code: number | null;
  files_scanned: number; online_checks: Array<{ name: string; status: string; detail: string }>;
  has_readme: boolean; has_install_doc: boolean; description: string; evidence_ids: string[];
  issues_found: string[]; repo_created_at: string; topics: string[];
}

const FORBIDDEN_WORDS = ['一键部署成功', '秒上手', '绝对', '百分百', '100%', '最强', '神器', '吊打', '完爆', '保证', '治愈', '医疗', '投资回报', '稳赚', '翻倍'];

export function checkForbidden(text: string): string[] {
  return FORBIDDEN_WORDS.filter(w => text.includes(w));
}

export function fmtDuration(s: number | null): string {
  if (s == null) return '未记录';
  if (s < 1) return '不到 1 秒';
  if (s < 60) return `${Math.max(1, Math.round(s))} 秒`;
  return `${Math.floor(s / 60)} 分 ${Math.round(s % 60)} 秒`;
}

// verdict → 标题措辞约束（FR-05：build_failed 不得出现跑通/成功/可用）
export function titleMustNotContain(verdict: Verdict): string[] {
  if (verdict === 'build_failed') return ['跑通', '成功', '可用', '亲测', '实测通过'];
  return [];
}

export function checkTitle(verdict: Verdict, title: string): string[] {
  const errs: string[] = [];
  for (const w of titleMustNotContain(verdict)) if (title.includes(w)) errs.push(`标题含违禁词「${w}」(verdict=${verdict})`);
  return errs;
}

// 标题长度平台限制（FR-06 ⑥）
export const TITLE_LIMITS: Record<string, number> = { bilibili: 80, douyin: 30, xiaohongshu: 20, wechat: 32, site: 60 };

export function buildBundle(facts: LabFacts, evidenceMap: Map<string, any>): ContentBundle {
  const shortName = facts.repo_full_name.split('/')[1];
  const buildSec = facts.build_seconds;
  const verdictLabel: Record<Verdict, string> = {
    verified: '实测通过', partially_verified: '部分实测通过', build_failed: '实测失败（如实记录）',
    untestable: '无法实测', unsafe: '安全风险', static_review: '静态评审',
  };
  const isPos = facts.verdict === 'verified' || facts.verdict === 'partially_verified';

  const siteTitle = `${shortName} 实测：${verdictLabel[facts.verdict]}${buildSec != null ? `，构建耗时 ${fmtDuration(buildSec)}` : ''}`;
  const summary = buildSummary(facts);
  const claims = buildClaims(facts);
  const article = buildArticle(facts);
  const script = buildScript(facts, evidenceMap);
  const faq = buildFaq(facts);
  const xhs = buildXhs(facts, evidenceMap);

  return {
    content_id: uuid(),
    candidate_id: '',
    lang: 'zh-CN',
    repo: { full_name: facts.repo_full_name, url: facts.repo_url, stars_at_test: facts.stars_at_test, language: facts.language },
    verdict: facts.verdict,
    summary_80: summary,
    titles: {
      bilibili: clampTitle(`${shortName}开源项目AI实测${verdictLabel[facts.verdict]}`, 'bilibili'),
      douyin: clampTitle(`${shortName}AI实测${verdictLabel[facts.verdict]}`, 'douyin'),
      xiaohongshu: clampTitle(`${shortName}实测`, 'xiaohongshu'),
      wechat: clampTitle(`${shortName}实测报告${verdictLabel[facts.verdict]}`, 'wechat'),
      site: clampTitle(siteTitle, 'site'),
    },
    script_60s: script,
    article: { markdown: article, faq },
    xiaohongshu: xhs,
  x_post: buildXPost(facts),
  claims,
  ai_disclosure: true,
  evidence_ids: facts.evidence_ids,
  };
}

function buildXPost(facts: LabFacts): string {
  const label = { verified: '实测通过', partially_verified: '部分实测通过', build_failed: '实测未跑通', untestable: '无法实测', unsafe: '安全风险', static_review: '静态评审' }[facts.verdict];
  const short = shortDescription(facts);
  return `${facts.repo_full_name} ${label}：${short} 构建耗时 ${fmtDuration(facts.build_seconds)}。证据链：${facts.evidence_ids.length} 项。AI 生成，结论绑定证据。`;
}

function clampTitle(t: string, platform: string): string {
  const max = TITLE_LIMITS[platform] ?? 60;
  return [...t].length > max ? [...t].slice(0, max - 1).join('') + '…' : t;
}

function buildSummary(facts: LabFacts): string {
  const label = { verified: 'AI 实测通过', partially_verified: 'AI 部分实测通过', build_failed: 'AI 实测未跑通', untestable: '暂无法实测', unsafe: '存在安全风险', static_review: 'AI 静态评审' }[facts.verdict];
  const buildPart = facts.build_seconds != null ? `构建 ${fmtDuration(facts.build_seconds)}` : '构建信息未记录';
  const risk = facts.issues_found.length > 0 ? `注意 ${facts.issues_found.length} 处隐患` : '未发现明显风险';
  return `${label}：${shortDescription(facts)}。${buildPart}，${risk}。适合快速评估该项目是否值得上手，不适合需要深度定制的团队直接照搬。`;
}

function shortDescription(facts: LabFacts): string {
  const d = facts.description.trim();
  if (!d) return '该仓库为' + facts.repo_full_name + '（' + facts.language + '）';
  return d.length > 40 ? d.slice(0, 40) + '…' : d;
}

function buildClaims(facts: LabFacts): ContentBundle['claims'] {
  const c: ContentBundle['claims'] = [];
  if (facts.build_seconds != null) c.push({ text: `构建耗时 ${fmtDuration(facts.build_seconds)}`, source: 'evidence', ref: 'build_seconds', field: 'build_seconds' });
  if (facts.run_seconds != null) c.push({ text: `运行耗时 ${fmtDuration(facts.run_seconds)}`, source: 'evidence', ref: 'run_seconds', field: 'run_seconds' });
  c.push({ text: `静态扫描 ${facts.files_scanned} 个关键文件`, source: 'evidence', ref: 'file_scan', field: 'files_scanned' });
  c.push({ text: `Star 数 ${facts.stars_at_test}`, source: 'repo_meta', ref: 'repo', field: 'stars_at_test' });
  c.push({ text: `语言 ${facts.language}`, source: 'repo_meta', ref: 'repo', field: 'language' });
  c.push({ text: `verdict=${facts.verdict}`, source: 'evidence', ref: 'verdict', field: 'verdict' });
  for (const oc of facts.online_checks) {
    c.push({ text: `在线验证 ${oc.name}:${oc.status}`, source: 'evidence', ref: 'online_check', field: `online_${oc.name}` });
  }
  return c;
}

function buildArticle(facts: LabFacts): string {
  const name = facts.repo_full_name;
  const v = facts.verdict;
  const parts: string[] = [];
  parts.push(`## ${name} AI 实测报告`);
  parts.push('');
  parts.push(`**结论**：${buildSummary(facts)}`);
  parts.push('');
  parts.push('### 它能干什么');
  parts.push(shortDescription(facts) + (facts.topics.length ? `（标签：${facts.topics.join('、')}）` : ''));
  parts.push('');
  parts.push('### 我怎么测的');
  parts.push(v === 'static_review' || v === 'untestable'
    ? '本报告基于 AI 静态评审（仓库文件树、README、构建配置的自动化分析），未在沙箱中执行仓库代码。Cloudflare 环境无 Docker 沙箱，如实标注。'
    : `AI 自动拉取仓库关键文件（package.json/Dockerfile/README 等 ${facts.files_scanned} 个），完成规则扫描与在线验证（${facts.online_checks.length} 项）。构建耗时 ${fmtDuration(facts.build_seconds)}。`);
  parts.push('');
  parts.push('### 实测数据');
  parts.push('| 项目 | 数值 | 来源 |');
  parts.push('|---|---|---|');
  parts.push(`| 构建耗时 | ${fmtDuration(facts.build_seconds)} | build_seconds |`);
  parts.push(`| 运行/验证耗时 | ${fmtDuration(facts.run_seconds)} | run_seconds |`);
  parts.push(`| 静态扫描文件数 | ${facts.files_scanned} | file_scan |`);
  for (const oc of facts.online_checks) {
    parts.push(`| 在线验证：${oc.name} | ${oc.status} | online_${oc.name} |`);
  }
  parts.push('');
  parts.push('### 踩坑记录');
  if (facts.issues_found.length > 0) {
    parts.push(...facts.issues_found.map((s, i) => `${i + 1}. ${s}`));
  } else {
    parts.push('本次实测未发现踩坑点（自动扫描与在线验证均无异常命中）。');
  }
  parts.push('');
  parts.push('### 适合 / 不适合');
  parts.push(`- 适合：想快速评估 ${name} 是否值得投入的技术选型者、关注开源新项目的开发者。`);
  parts.push('- 不适合：需要生产级 SLA 保障、深度定制或合规审查的团队直接照搬本报告结论。');
  parts.push('');
  parts.push('### AI 生成标识');
  parts.push('本文由 AI（Probe 流水线）生成，实测环境：Cloudflare Workers（无沙箱静态分析 + 在线验证）。所有结论均绑定证据编号，可点击下方证据链回溯。');
  parts.push('');
  parts.push(`> 仓库地址：[${name}](${facts.repo_url})`);
  return parts.join('\n');
}

function buildScript(facts: LabFacts, evidenceMap: Map<string, any>): ContentBundle['script_60s'] {
  const s: ContentBundle['script_60s'] = [];
  const label = { verified: '跑通了', partially_verified: '部分跑通', build_failed: '没跑通', untestable: '无法测试', unsafe: '有风险', static_review: '静态看完了' }[facts.verdict];
  s.push({ t: '00:00-00:03', say: `${facts.repo_full_name.split('/')[1]}，AI 替你${label}。`, visual: `ev:${facts.evidence_ids[0] ?? 'file_scan'}` });
  s.push({ t: '00:03-00:10', say: shortDescription(facts), visual: `screenshot:cover` });
  s.push({ t: '00:10-00:20', say: `构建${facts.build_seconds != null ? `耗时${fmtDuration(facts.build_seconds)}` : '未记录'}，扫描${facts.files_scanned}个关键文件。`, visual: `ev:${facts.evidence_ids[1] ?? 'online_check'}` });
  s.push({ t: '00:20-00:35', say: facts.issues_found.length ? `踩坑：${facts.issues_found[0]}` : '未发现明显踩坑。', visual: `ev:${facts.evidence_ids[2] ?? 'file_scan'}` });
  s.push({ t: '00:35-00:45', say: facts.verdict === 'verified' ? '结论：可以上手试。' : '结论：按需评估，别急着用。', visual: 'chart:verdict' });
  s.push({ t: '00:30-00:60', say: '完整证据链在站内主页。', visual: 'chart:cta' });
  return s;
  void evidenceMap;
}

function buildFaq(facts: LabFacts): ContentBundle['article']['faq'] {
  return [
    { q: '这个实测是怎么做的？', a: 'AI 在 Cloudflare Workers 环境拉取仓库关键文件做静态扫描，辅以在线验证（GitHub API 可达性、文档完整性等），全部证据带哈希存档，未在沙箱执行仓库代码。' },
    { q: '结论可信吗？', a: `verdict=${facts.verdict}，每个数字可回溯到证据字段（构建/运行耗时、扫描文件数、Star 数）。本站遵守「未跑通不下结论」原则。` },
    { q: '如何复现？', a: `访问仓库 ${facts.repo_url}，按 README 指引操作；或查看本页证据包中的文件清单与扫描规则版本。` },
    { q: facts.verdict === 'build_failed' ? '为什么没跑通？' : '有替代方案吗？', a: facts.verdict === 'build_failed' ? '实测失败原因已记录在证据日志中，如实标注，不美化。' : `可在本站检索同标签（${facts.topics.join('、') || '通用'}）项目的对比清单。` },
  ];
}

function buildXhs(facts: LabFacts, evidenceMap: Map<string, any>): ContentBundle['xiaohongshu'] {
  const name = facts.repo_full_name.split('/')[1];
  return {
    title: clampTitle(`${name}AI实测`, 'xiaohongshu'),
    body: `${buildSummary(facts)}\n\n✅ 证据链公开\n✅ 结论绑定数据\n#开源项目 #${facts.language} #AI实测 #程序员`,
    tags: ['开源项目', 'AI实测', '程序员', facts.language],
    images: [{ type: 'cover', ref: `cover:auto` }, { type: 'evidence', ref: `ev:${facts.evidence_ids[0] ?? 'file_scan'}` }],
  };
}
