// Probe - 全局类型与领域模型（PRD 2 术语 / 9 状态机 / 11.2 契约）
export interface Env {
  DB: D1Database;
  BUCKET?: R2Bucket;  // R2 启用后可用；未启用时自动降级 D1 blob
  SITE_NAME: string;
  SITE_URL: string;
  TIMEZONE: string;
  MAX_REPOS_PER_DAY: string;
  MAX_PUBLISH_PER_DAY: string;
  DAILY_LLM_USD_CAP: string;
  HUMAN_APPROVAL_MODE: string;
  ENABLE_UNOFFICIAL_ADAPTERS: string;
  LAB_MODE: string;
  SCOUT_MIN_STARS: string;
  SCOUT_MAX_PAGES: string;
  GITHUB_TOKEN?: string;
  LLM_API_KEY?: string;
  LLM_BASE_URL?: string;
  LLM_MODEL?: string;
  ADMIN_TOKEN?: string;
  METRICS_WEBHOOK_URL?: string;
}

export type Verdict = 'verified' | 'partially_verified' | 'build_failed' | 'untestable' | 'unsafe' | 'static_review';
export type CandidateStatus =
  | 'discovered' | 'scored' | 'queued' | 'prescanning' | 'blocked' | 'testable'
  | 'testing' | 'verified' | 'partially_verified' | 'build_failed' | 'untestable'
  | 'content' | 'ready_to_publish' | 'published' | 'manual_required'
  | 'rejected' | 'qa_failed' | 'skipped' | 'measured' | 'archived' | 'no_candidate';
export type PublicationStatus =
  | 'pending' | 'claimed' | 'uploading' | 'submitted' | 'reviewing'
  | 'published' | 'rejected' | 'failed' | 'manual_required' | 'archived' | 'retracted';

export interface RepoRow { id: string; full_name: string; url: string; description: string; language: string; topics: string; license: string; created_at: string; first_seen_at: string; }
export interface SnapshotRow { id: string; repo_id: string; ts: string; stars: number; forks: number; open_issues: number; source: string; }
export interface CandidateRow { id: string; repo_id: string; day: string; heat: number; velocity_24h: number; suspicion_score: number; suspicion_reasons: string; vertical_hits: string; status: string; verdict: string | null; created_at: string; updated_at: string; }
export interface LabRunRow { id: string; candidate_id: string; attempt: number; status: string; verdict: string | null; runbook: string; build_seconds: number | null; run_seconds: number | null; exit_code: number | null; started_at: string; ended_at: string | null; error: string | null; }
export interface EvidenceRow { id: string; lab_run_id: string; kind: string; uri: string; sha256: string; meta: string; }
export interface ContentRow { id: string; candidate_id: string; version: number; status: string; bundle: string; qa: string; prompt_versions: string; model_versions: string; created_at: string; updated_at: string; }
export interface PublicationRow { id: string; content_id: string; platform: string; variant: string; status: string; idempotency_key: string; external_id: string | null; url: string | null; scheduled_at: string | null; published_at: string | null; error: string | null; manual_package_uri: string | null; }

// PRD 11.2 Content Bundle JSON Schema
export interface ContentBundle {
  content_id: string;
  candidate_id: string;
  lang: 'zh-CN';
  repo: { full_name: string; url: string; stars_at_test: number; language: string };
  verdict: Verdict;
  summary_80: string;
  titles: { bilibili: string; douyin: string; xiaohongshu: string; wechat: string; site: string };
  script_60s: Array<{ t: string; say: string; visual: string }>;
  article: { markdown: string; faq: Array<{ q: string; a: string }> };
  xiaohongshu: { title: string; body: string; tags: string[]; images: Array<{ type: string; ref: string }> };
  x_post: string;
  claims: Array<{ text: string; source: 'evidence' | 'repo_meta'; ref: string; field: string }>;
  ai_disclosure: true;
  evidence_ids: string[];
}

export const CANDIDATE_STATE_MACHINE: Record<string, string[]> = {
  discovered: ['scored'],
  scored: ['queued', 'skipped'],
  queued: ['prescanning'],
  prescanning: ['testable', 'blocked'],
  testable: ['testing'],
  testing: ['verified', 'partially_verified', 'build_failed', 'untestable'],
  content: ['ready_to_publish', 'qa_failed'],
  ready_to_publish: ['published', 'manual_required', 'rejected'],
  published: ['measured', 'archived'],
  // 中间态别名（testing 结束后写 verdict 为 status）
  verified: ['content'],
  partially_verified: ['content'],
  build_failed: ['content'],
  untestable: ['archived'],
};

export const PUBLICATION_STATE_MACHINE: Record<string, string[]> = {
  pending: ['claimed', 'manual_required'],
  claimed: ['uploading', 'failed', 'manual_required'],
  uploading: ['submitted', 'failed', 'manual_required'],
  submitted: ['reviewing', 'published', 'rejected', 'failed'],
  reviewing: ['published', 'rejected', 'failed'],
  failed: ['claimed', 'archived'],           // 同幂等键重试 ≤3（E-10/E-11）
  manual_required: ['published', 'archived'],
  published: ['retracted', 'archived', 'measured'],
};

export function nowIso(): string { return new Date().toISOString(); }
export function todayShanghai(): string {
  // Asia/Shanghai = UTC+8，日切按北京时间 0 点
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
}
export function uuid(): string { return crypto.randomUUID(); }
