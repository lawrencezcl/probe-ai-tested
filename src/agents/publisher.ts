// PublisherAgent（FR-09）：幂等发布 + manual_required 发布包
// 官方 API 渠道默认仅 1 个可用实现：自有站（site）全自动；其余平台 → manual_required 发布包。
import type { Env } from '../types.ts';
import { nowIso, uuid } from '../types.ts';
import { run, one, all, sha256, putObject } from '../lib/db.ts';
import { PUBLICATION_STATE_MACHINE } from '../types.ts';

export interface PublishPackage {
  platform: string; title: string; body: string; tags: string[];
  video_ref: string | null; images: Array<{ type: string; ref: string }>;
  idempotency_key: string; manifest: Record<string, unknown>;
}

export function idempotencyKey(contentId: string, version: number, platform: string, variant: string): string {
  // sha256(content_id + version + platform + variant) 截断
  const raw = `${contentId}#${version}#${platform}#${variant}`;
  // 小工具：SHA-256 同步计算（小数据可用纯 JS 实现）；这里直接用 SubtleCrypto（异步包装在调用方）
  return `idem-${raw}`;
}

export async function idempotencyKeyAsync(contentId: string, version: number, platform: string, variant: string): Promise<string> {
  const raw = `${contentId}#${version}#${platform}#${variant}`;
  return `sha256:${(await sha256(raw)).slice(0, 32)}`;
}

// 平台能力矩阵（PRD 附录 C，首版只启用官方/授权渠道）
export const PLATFORM_CAPS: Record<string, { official_api: boolean; note: string }> = {
  site: { official_api: true, note: '自有站：静态构建，全自动化主承接' },
  github: { official_api: true, note: 'GitHub 榜单仓库/Pages（暂未启用，预留）' },
  x: { official_api: false, note: 'API v2 需付费档凭据，未配置 → manual_required' },
  wechat: { official_api: false, note: '公众号个人未认证无 freepublish 权限 → manual_required' },
  bilibili: { official_api: false, note: '开放平台需机构资质 → manual_required' },
  douyin: { official_api: false, note: '需企业主体+权限审核 → manual_required' },
  kuaishou: { official_api: false, note: '需入驻审核 → manual_required' },
  xiaohongshu: { official_api: false, note: '无第三方发布接口 → manual_required' },
  shipinhao: { official_api: false, note: '无第三方发布接口 → manual_required' },
  youtube: { official_api: false, note: 'Data API v3 OAuth 未配置 → manual_required' },
};

// 发布一个 content 到一个平台：site 渠道全自动，其他生成发布包
export async function publish(env: Env, contentId: string, bundle: any, platform: string, variant = 'article'): Promise<{ publicationId: string; status: string; url?: string; packageUri?: string }> {
  const version = 1;
  const idem = await idempotencyKeyAsync(contentId, version, platform, variant);
  // 幂等：同 key 已发布则直接返回既有记录
  const existing = await one<any>(env, `SELECT * FROM publication WHERE idempotency_key = ?`, idem);
  if (existing) return { publicationId: existing.id, status: existing.status, url: existing.url ?? undefined, packageUri: existing.manual_package_uri ?? undefined };

  const pubId = uuid();
  await run(env, `INSERT INTO publication (id, content_id, platform, variant, status, idempotency_key, scheduled_at)
    VALUES (?, ?, ?, ?, 'pending', ?, ?)`, pubId, contentId, platform, variant, idem, nowIso());

  if (platform === 'site') {
    // 自有站全自动：publication → published，URL 为站内项目页
    const url = `${env.SITE_URL}/repo/${bundle.repo.full_name}`;
    await run(env, `UPDATE publication SET status = 'published', url = ?, external_id = ?, published_at = ? WHERE id = ?`,
      url, `site:${bundle.repo.full_name}`, nowIso(), pubId);
    return { publicationId: pubId, status: 'published', url };
  }

  // 无 API / 未配置凭据 → manual_required + 发布包（FR-09 / 11.4 接管最小包）
  const pkg: PublishPackage = {
    platform, title: (bundle.titles as any)[platformMap(platform)] ?? bundle.titles.site,
    body: bundle.article.markdown, tags: bundle.xiaohongshu?.tags ?? [],
    video_ref: null, images: bundle.xiaohongshu?.images ?? [],
    idempotency_key: idem,
    manifest: {
      content_id: contentId, platform, variant, verdict: bundle.verdict,
      ai_disclosure: true, repo: bundle.repo,
      notice: '本内容由 AI 生成（Probe 流水线），发布前请按平台要求勾选 AI 声明。',
      generated_at: nowIso(),
    },
  };
  const key = `packages/${contentId}/${platform}.json`;
  const body = JSON.stringify(pkg, null, 2);
  await putObject(env, key, body, 'application/json');
  const hash = await sha256(body);
  await run(env, `INSERT INTO changelog (id, scope, subject, detail, created_at) VALUES (?, 'package', ?, ?, ?)`,
    uuid(), `${platform}:${contentId}`, JSON.stringify({ sha256: hash, key }), nowIso());
  await run(env, `UPDATE publication SET status = 'manual_required', manual_package_uri = ? WHERE id = ?`, key, pubId);
  return { publicationId: pubId, status: 'manual_required', packageUri: key };
}

function platformMap(platform: string): string {
  const m: Record<string, string> = { bilibili: 'bilibili', douyin: 'douyin', xiaohongshu: 'xiaohongshu', wechat: 'wechat', x: 'site', site: 'site' };
  return m[platform] ?? 'site';
}

// 状态机守卫（9.2：禁止回跳）
export function canTransition(from: string, to: string): boolean {
  return (PUBLICATION_STATE_MACHINE[from] ?? []).includes(to);
}

// 已发布回填（manual_required → published）
export async function backfill(env: Env, publicationId: string, url: string): Promise<{ ok: boolean; reason?: string }> {
  const pub = await one<any>(env, `SELECT * FROM publication WHERE id = ?`, publicationId);
  if (!pub) return { ok: false, reason: 'publication not found' };
  if (!canTransition(pub.status, 'published')) return { ok: false, reason: `illegal transition ${pub.status} -> published` };
  await run(env, `UPDATE publication SET status = 'published', url = ?, published_at = ?, external_id = COALESCE(external_id, ?) WHERE id = ?`,
    url, nowIso(), `manual:${publicationId}`, publicationId);
  return { ok: true };
}

// 48h 超时自动归档（manual_required 超 48 小时未回填）
export async function archiveStaleManual(env: Env): Promise<number> {
  const cutoff = new Date(Date.now() - 48 * 3600_000).toISOString();
  const rows = await all<any>(env, `SELECT id FROM publication WHERE status = 'manual_required' AND scheduled_at < ?`, cutoff);
  for (const r of rows) {
    await run(env, `UPDATE publication SET status = 'archived' WHERE id = ?`, r.id);
  }
  return rows.length;
}

// mock 平台（e2e 测试 T-07 用）：记录发布次数，用于断言幂等
export const mockPlatform = { calls: 0, records: [] as string[] };
export async function mockPublish(env: Env, contentId: string, platform: string, variant: string): Promise<{ id: string; calls: number }> {
  mockPlatform.calls++;
  const idem = await idempotencyKeyAsync(contentId, 1, platform, variant);
  if (!mockPlatform.records.includes(idem)) mockPlatform.records.push(idem);
  return { id: idem, calls: mockPlatform.calls };
}
