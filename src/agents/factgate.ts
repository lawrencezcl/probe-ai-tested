// FactGate 事实门禁（FR-06）：程序化校验，打回 ≤2 轮
// ① JSON Schema(zod) ② claims 100% 映射 ③ 禁用词 ④ AI 标识 ⑤ 证据完整性 ⑥ 标题长度 ⑦ verdict 措辞
import { z } from 'zod';
import type { ContentBundle } from '../types.ts';
import { TITLE_LIMITS, checkTitle, checkForbidden } from './writer.ts';

export const BundleSchema = z.object({
  content_id: z.string().min(1),
  candidate_id: z.string().min(1),
  lang: z.literal('zh-CN'),
  repo: z.object({
    full_name: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
    url: z.string().url(),
    stars_at_test: z.number().int().nonnegative(),
    language: z.string().min(1),
  }),
  verdict: z.enum(['verified', 'partially_verified', 'build_failed', 'untestable', 'unsafe', 'static_review']),
  summary_80: z.string().min(10).max(200),
  titles: z.object({
    bilibili: z.string().min(1),
    douyin: z.string().min(1),
    xiaohongshu: z.string().min(1),
    wechat: z.string().min(1),
    site: z.string().min(1),
  }),
  script_60s: z.array(z.object({ t: z.string(), say: z.string(), visual: z.string() })).min(3),
  article: z.object({
    markdown: z.string().min(100),
    faq: z.array(z.object({ q: z.string(), a: z.string() })).min(3),
  }),
  xiaohongshu: z.object({
    title: z.string().min(1),
    body: z.string().max(1000),
    tags: z.array(z.string()),
    images: z.array(z.object({ type: z.string(), ref: z.string() })),
  }),
  x_post: z.string().max(280),
  claims: z.array(z.object({
    text: z.string(),
    source: z.enum(['evidence', 'repo_meta']),
    ref: z.string(),
    field: z.string(),
  })),
  ai_disclosure: z.literal(true),
  evidence_ids: z.array(z.string()),
});

export interface FactContext {
  // 证据事实字段（Lab 产出）
  facts: {
    build_seconds: number | null;
    run_seconds: number | null;
    exit_code: number | null;
    verdict: string;
    files_scanned: number;
    stars_at_test: number;
    language: string;
    online_checks: Array<{ name: string; status: string }>;
    evidence_exists: { build_log: boolean; run_log: boolean; file_scan: boolean; online_check: boolean };
    has_screenshot: boolean;
  };
  evidenceIds: Set<string>;
}

export interface QaResult { pass: boolean; reasons: string[]; round: number; }

export function runFactGate(bundle: ContentBundle, ctx: FactContext, round = 1): QaResult {
  const reasons: string[] = [];

  // ① Schema
  const parsed = BundleSchema.safeParse(bundle);
  if (!parsed.success) {
    reasons.push(`schema: ${parsed.error.issues.slice(0, 5).map(i => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    return { pass: false, reasons, round };
  }

  // ④ AI 标识
  if (bundle.ai_disclosure !== true) reasons.push('ai_disclosure: 必须为 true');

  // ② claims 映射完整性：每条 claim 的 field 必须存在于事实上下文
  for (const c of bundle.claims) {
    if (c.source === 'evidence') {
      const knownFields: Record<string, unknown> = {
        build_seconds: ctx.facts.build_seconds, run_seconds: ctx.facts.run_seconds,
        verdict: ctx.facts.verdict, files_scanned: ctx.facts.files_scanned,
        ...Object.fromEntries(ctx.facts.online_checks.map(o => [`online_${o.name}`, o.status])),
      };
      if (!(c.field in knownFields)) reasons.push(`claims: 未知字段 ${c.field}（${c.text}）`);
    } else if (c.source === 'repo_meta') {
      const knownMeta: Record<string, unknown> = { stars_at_test: ctx.facts.stars_at_test, language: ctx.facts.language };
      if (!(c.field in knownMeta)) reasons.push(`claims: 未知 repo_meta 字段 ${c.field}（${c.text}）`);
    }
    // claims 数字必须在证据中精确匹配（FR-06 ②：篡改数字必被拒）
    if (c.field === 'build_seconds' && ctx.facts.build_seconds != null) {
      if (!matchNumber(c.text, ctx.facts.build_seconds)) reasons.push(`claims: build_seconds 数字与证据不符（${c.text} vs ${ctx.facts.build_seconds}）`);
    }
    if (c.field === 'run_seconds' && ctx.facts.run_seconds != null) {
      if (!matchNumber(c.text, ctx.facts.run_seconds)) reasons.push(`claims: run_seconds 数字与证据不符（${c.text} vs ${ctx.facts.run_seconds}）`);
    }
    if (c.field === 'stars_at_test' && !matchNumber(c.text, ctx.facts.stars_at_test)) reasons.push(`claims: stars 数字与证据不符（${c.text} vs ${ctx.facts.stars_at_test}）`);
    if (c.field === 'files_scanned' && !matchNumber(c.text, ctx.facts.files_scanned)) reasons.push(`claims: files_scanned 数字与证据不符（${c.text} vs ${ctx.facts.files_scanned}）`);
  }

  // ⑤ 证据完整性：verified 必须有构建日志 + 运行日志 + exit_code 0 + 截图或等价输出
  if (bundle.verdict === 'verified') {
    const ev = ctx.facts.evidence_exists;
    if (!ev.build_log) reasons.push('evidence: verified 缺少构建日志');
    if (!ev.run_log && !ev.online_check) reasons.push('evidence: verified 缺少运行/在线验证日志');
    if (ctx.facts.exit_code !== 0) reasons.push(`evidence: verified 但 exit_code=${ctx.facts.exit_code}`);
    if (!ctx.facts.has_screenshot && !ev.online_check) reasons.push('evidence: verified 但无截图且无在线验证输出');
  }
  // evidence_ids 必须真实存在
  for (const id of bundle.evidence_ids) {
    if (!ctx.evidenceIds.has(id)) reasons.push(`evidence_ids: ${id} 不存在`);
  }

  // ③ 禁用词
  const allText = [bundle.summary_80, bundle.article.markdown, ...bundle.claims.map(c => c.text), bundle.x_post].join('\n');
  const forbidden = checkForbidden(allText);
  if (forbidden.length) reasons.push(`forbidden: 禁用词 ${forbidden.join('、')}`);

  // ⑥ 标题长度
  for (const [platform, limit] of Object.entries(TITLE_LIMITS)) {
    const t = (bundle.titles as any)[platform] as string;
    if (t && [...t].length > limit) reasons.push(`title: ${platform} 标题超长（${[...t].length} > ${limit}）`);
  }

  // ⑦ verdict 措辞
  for (const [platform, t] of Object.entries(bundle.titles)) {
    const errs = checkTitle(bundle.verdict, t);
    if (errs.length) reasons.push(`title[${platform}]: ${errs.join('; ')}`);
  }

  // ② 补充：summary 必须含适合/不适合（PRD FR-05）
  if (!/适合/.test(bundle.summary_80) || !/不适合/.test(bundle.summary_80)) {
    reasons.push('summary: 必须同时包含「适合」与「不适合」');
  }

  return { pass: reasons.length === 0, reasons, round };
}

// 数字精确匹配：把 claim 文本里的数字抽出来比对（支持「3 分 12 秒」「不到 1 秒」格式）
function matchNumber(text: string, expected: number): boolean {
  if (/不到 1 秒|未记录/.test(text) && (expected < 1 || expected == null)) return true;
  const nums = text.match(/\d+/g)?.map(Number) ?? [];
  if (nums.length === 0) return false;
  if (expected >= 60) {
    const m = /(\d+)\s*分\s*(\d+)?\s*秒?/.exec(text);
    if (m) {
      const total = Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0);
      return total === expected;
    }
    return nums.includes(expected);
  }
  if (expected < 1) return true;  // 「不到 1 秒」口径
  const rounded = Math.round(expected);
  return nums.includes(rounded) || nums.includes(Math.floor(expected)) || nums.includes(Math.ceil(expected));
}
