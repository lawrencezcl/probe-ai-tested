-- Probe D1 schema (PostgreSQL dialect compatible subset, executed via wrangler d1)
-- PRD 10.1 核心表 + Cloudflare 适配（task_state 调度锁、site_cache 站点产物缓存）

CREATE TABLE IF NOT EXISTS repo (
  id TEXT PRIMARY KEY,
  full_name TEXT UNIQUE NOT NULL,
  url TEXT NOT NULL,
  description TEXT DEFAULT '',
  language TEXT DEFAULT 'unknown',
  topics TEXT DEFAULT '[]',        -- jsonb → TEXT(json string)
  license TEXT DEFAULT 'unknown',
  created_at TEXT NOT NULL,
  first_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS repo_snapshot (
  id TEXT PRIMARY KEY,
  repo_id TEXT NOT NULL REFERENCES repo(id),
  ts TEXT NOT NULL,
  stars INTEGER DEFAULT 0,
  forks INTEGER DEFAULT 0,
  open_issues INTEGER DEFAULT 0,
  source TEXT DEFAULT 'graphql',
  UNIQUE(repo_id, ts, source)
);

CREATE TABLE IF NOT EXISTS candidate (
  id TEXT PRIMARY KEY,
  repo_id TEXT NOT NULL REFERENCES repo(id),
  day TEXT NOT NULL,
  heat REAL DEFAULT 0,
  velocity_24h REAL DEFAULT 0,
  suspicion_score INTEGER DEFAULT 0,
  suspicion_reasons TEXT DEFAULT '[]',
  vertical_hits TEXT DEFAULT '[]',
  status TEXT DEFAULT 'discovered',
  verdict TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_candidate_day ON candidate(day);
CREATE INDEX IF NOT EXISTS idx_candidate_status ON candidate(status);

CREATE TABLE IF NOT EXISTS lab_run (
  id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL REFERENCES candidate(id),
  attempt INTEGER DEFAULT 1,
  status TEXT DEFAULT 'running',
  verdict TEXT,
  runbook TEXT DEFAULT '{}',
  build_seconds REAL,
  run_seconds REAL,
  exit_code INTEGER,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  error TEXT
);

CREATE TABLE IF NOT EXISTS evidence (
  id TEXT PRIMARY KEY,
  lab_run_id TEXT NOT NULL REFERENCES lab_run(id),
  kind TEXT NOT NULL,               -- build_log | run_log | meta | online_check | file_scan
  uri TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  meta TEXT DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_evidence_run ON evidence(lab_run_id);

CREATE TABLE IF NOT EXISTS content (
  id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL REFERENCES candidate(id),
  version INTEGER DEFAULT 1,
  status TEXT DEFAULT 'draft',
  bundle TEXT NOT NULL,             -- Content Bundle JSON (PRD 11.2)
  qa TEXT DEFAULT '{}',
  prompt_versions TEXT DEFAULT '{}',
  model_versions TEXT DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(candidate_id, version)
);

CREATE TABLE IF NOT EXISTS publication (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES content(id),
  platform TEXT NOT NULL,
  variant TEXT DEFAULT 'article',
  status TEXT DEFAULT 'pending',
  idempotency_key TEXT UNIQUE NOT NULL,
  external_id TEXT,
  url TEXT,
  scheduled_at TEXT,
  published_at TEXT,
  error TEXT,
  manual_package_uri TEXT
);
CREATE INDEX IF NOT EXISTS idx_publication_status ON publication(status);

CREATE TABLE IF NOT EXISTS metric (
  id TEXT PRIMARY KEY,
  publication_id TEXT NOT NULL REFERENCES publication(id),
  ts TEXT NOT NULL,
  views INTEGER DEFAULT 0,
  likes INTEGER DEFAULT 0,
  comments INTEGER DEFAULT 0,
  shares INTEGER DEFAULT 0,
  follows INTEGER DEFAULT 0,
  is_estimated INTEGER DEFAULT 0,
  raw TEXT DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES content(id),
  field TEXT,
  action TEXT,
  reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS experiment (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  arm TEXT NOT NULL,
  content_id TEXT,
  assigned_at TEXT NOT NULL,
  outcome TEXT DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS incident (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  severity TEXT DEFAULT 'info',
  detail TEXT DEFAULT '{}',
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_incident_created ON incident(created_at);

CREATE TABLE IF NOT EXISTS budget (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  used REAL DEFAULT 0,
  cap REAL DEFAULT 0,
  PRIMARY KEY (day, kind)
);

CREATE TABLE IF NOT EXISTS task_state (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS site_cache (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,              -- 渲染好的 HTML / JSON / XML
  content_type TEXT DEFAULT 'text/html; charset=utf-8',
  generated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS page_event (
  id TEXT PRIMARY KEY,
  event TEXT NOT NULL,              -- PRD 10.4 埋点
  props TEXT DEFAULT '{}',
  ts TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_page_event_ts ON page_event(ts);

CREATE TABLE IF NOT EXISTS collection_item (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  content_id TEXT NOT NULL REFERENCES content(id),
  rank INTEGER DEFAULT 0,
  added_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_collection_slug ON collection_item(slug);

CREATE TABLE IF NOT EXISTS changelog (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,              -- collection | site | experiment
  subject TEXT NOT NULL,
  detail TEXT DEFAULT '{}',
  created_at TEXT NOT NULL
);
