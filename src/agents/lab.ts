// LabAgent（FR-04 Cloudflare 适配版）：静态分析 + 在线验证 + 证据包
// 能力边界声明：无 Docker 沙箱 → 永不执行仓库代码，verdict 主口径为 static_review/partially_verified。
import type { Env, Verdict, LabRunRow } from '../types.ts';
import { nowIso, uuid } from '../types.ts';
import { run, one, all, sha256, putObject } from '../lib/db.ts';
import { fetchRepoFiles, SCAN_FILES } from './safety.ts';

export interface OnlineCheck { name: string; status: 'pass' | 'fail' | 'skip'; detail: string; ms: number; }

export interface LabResult {
  verdict: Verdict;
  build_seconds: number; run_seconds: number; exit_code: number | null;
  online_checks: OnlineCheck[];
  issues: string[];
  evidence_ids: string[];
  files_scanned: number;
  has_readme: boolean; has_install_doc: boolean;
}

// runbook：按项目类型决定验证策略（静态+在线）
export function makeRunbook(files: Array<{ path: string; content: string }>): { project_type: 'web' | 'cli' | 'library' | 'docker-compose' | 'unknown'; checks: string[] } {
  const names = files.map(f => f.path);
  const pkg = files.find(f => f.path === 'package.json');
  let type: 'web' | 'cli' | 'library' | 'docker-compose' | 'unknown' = 'unknown';
  if (names.includes('docker-compose.yml')) type = 'docker-compose';
  else if (names.includes('Dockerfile')) type = 'docker-compose';
  else if (pkg) {
    try {
      const j = JSON.parse(pkg.content);
      const hasServe = j.scripts && (j.scripts.start || j.scripts.dev || j.scripts.serve);
      const hasBin = j.bin;
      const hasMain = j.main || j.exports;
      type = hasServe ? 'web' : hasBin ? 'cli' : hasMain ? 'library' : 'unknown';
    } catch { type = 'unknown'; }
  }
  const checks: string[] = [];
  if (type === 'web') checks.push('pkg_scripts_present', 'readme_present', 'install_doc');
  else if (type === 'cli') checks.push('pkg_bin_present', 'readme_present', 'install_doc');
  else if (type === 'library') checks.push('pkg_entry_present', 'readme_present');
  else if (type === 'docker-compose') checks.push('compose_valid', 'readme_present');
  else checks.push('readme_present');
  return { project_type: type, checks };
}

// 在线验证（不执行仓库代码，只用只读 HTTP 探测）
export async function onlineChecks(env: Env, fullName: string, branch: string, files: Array<{ path: string; content: string }>): Promise<OnlineCheck[]> {
  const out: OnlineCheck[] = [];
  const t0 = () => Date.now();
  const headers: Record<string, string> = { 'User-Agent': 'probe-lab' };
  if (env.GITHUB_TOKEN) headers['Authorization'] = `Bearer ${env.GITHUB_TOKEN}`;

  // 1. 仓库 API 可达
  let s = t0();
  try {
    const r = await fetch(`https://api.github.com/repos/${fullName}`, { headers });
    out.push({ name: 'repo_api', status: r.ok ? 'pass' : 'fail', detail: `HTTP ${r.status}`, ms: Date.now() - s });
  } catch (e: any) {
    out.push({ name: 'repo_api', status: 'fail', detail: `network: ${e?.message ?? 'error'}`, ms: Date.now() - s });
  }

  // 2. README 可达（文档完整性）
  s = t0();
  const readme = files.find(f => f.path === 'README.md');
  out.push({ name: 'readme', status: readme ? 'pass' : 'fail', detail: readme ? `${readme.content.length} chars` : 'missing', ms: Date.now() - s });

  // 3. package.json / 构建配置解析
  const pkg = files.find(f => f.path === 'package.json');
  s = t0();
  if (pkg) {
    try {
      const j = JSON.parse(pkg.content);
      const installCmd = j.packageManager ? 'packageManager' : (j.scripts?.install || 'npm install');
      out.push({ name: 'pkg_parse', status: 'pass', detail: `name=${j.name ?? 'n/a'} install=${installCmd}`, ms: Date.now() - s });
    } catch (e: any) {
      out.push({ name: 'pkg_parse', status: 'fail', detail: `invalid JSON: ${e?.message ?? ''}`, ms: Date.now() - s });
    }
  } else {
    out.push({ name: 'pkg_parse', status: 'skip', detail: 'no package.json', ms: 0 });
  }

  // 4. 分支 HEAD 可达（代码可拉取）
  s = t0();
  try {
    const r = await fetch(`https://api.github.com/repos/${fullName}/commits/${branch}`, { headers });
    out.push({ name: 'branch_head', status: r.ok ? 'pass' : 'fail', detail: `HTTP ${r.status}`, ms: Date.now() - s });
  } catch (e: any) {
    out.push({ name: 'branch_head', status: 'fail', detail: `network: ${e?.message ?? 'error'}`, ms: Date.now() - s });
  }

  return out;
}

// 判定 verdict（Cloudflare 适配口径，方法论页公开说明）
export function decideVerdictLab(online: OnlineCheck[], files: Array<{ path: string; content: string }>): Verdict {
  const critical = online.filter(o => o.name === 'repo_api' || o.name === 'branch_head');
  if (critical.some(o => o.status === 'fail')) return 'untestable';
  const core = online.filter(o => o.name === 'readme' || o.name === 'pkg_parse');
  const failed = core.filter(o => o.status === 'fail');
  if (failed.length === 0) return 'partially_verified';
  if (online.every(o => o.status !== 'pass')) return 'untestable';
  return 'static_review';
}

export async function runLab(env: Env, candidateId: string, fullName: string, branch: string): Promise<LabResult> {
  const started = Date.now();
  const runId = uuid();
  await run(env, `INSERT INTO lab_run (id, candidate_id, attempt, status, runbook, started_at) VALUES (?, ?, 1, 'running', '{}', ?)`,
    runId, candidateId, nowIso());

  const files = await fetchRepoFiles(fullName, branch, env.GITHUB_TOKEN);
  const rb = makeRunbook(files);
  const online = await onlineChecks(env, fullName, branch, files);

  const buildSeconds = (Date.now() - started) / 1000;
  let verdict = decideVerdictLab(online, files);
  const issues: string[] = [];
  for (const o of online) if (o.status === 'fail') issues.push(`在线验证失败：${o.name}（${o.detail}）`);
  if (files.length === 0) issues.push('未获取到任何关键文件（仓库可能无 README/构建配置或网络受限）');

  // 证据包：file_scan / online_check / build_log / run_log
  const evidenceIds: string[] = [];
  const base = `evidence/${candidateId}/${runId}`;

  async function addEvidence(kind: string, uri: string, body: string, meta: Record<string, unknown>) {
    const evId = uuid();
    const hash = await sha256(body);
    await putObject(env, `${base}/${uri}`, body, 'text/plain; charset=utf-8');
    await run(env, `INSERT INTO evidence (id, lab_run_id, kind, uri, sha256, meta) VALUES (?, ?, ?, ?, ?, ?)`,
      evId, runId, kind, `${base}/${uri}`, hash, JSON.stringify(meta));
    evidenceIds.push(evId);
  }

  const scanReport = JSON.stringify({ files: files.map(f => f.path), patterns_version: 'v1' }, null, 2);
  await addEvidence('file_scan', 'file_scan.json', scanReport, { files: files.length });
  const onlineReport = JSON.stringify(online, null, 2);
  await addEvidence('online_check', 'online_checks.json', onlineReport, { checks: online, count: online.length });
  const buildLog = `[probe-lab] start=${new Date(started).toISOString()} repo=${fullName} branch=${branch}\n[probe-lab] files_fetched=${files.length} runbook=${JSON.stringify(rb)}\n[probe-lab] mode=cloud_no_sandbox static_analysis_only\n`;
  await addEvidence('build_log', 'build.log', buildLog, { seconds: buildSeconds });
  const runLog = online.map(o => `[check] ${o.name} -> ${o.status} (${o.ms}ms) ${o.detail}`).join('\n') + `\n[probe-lab] verdict=${verdict}\n`;
  await addEvidence('run_log', 'run.log', runLog, {});

  // untestable 修正：文件全缺 → untestable
  if (files.length === 0) verdict = 'untestable';

  const runSeconds = (Date.now() - started) / 1000 - buildSeconds;
  await run(env, `UPDATE lab_run SET status = 'done', verdict = ?, runbook = ?, build_seconds = ?, run_seconds = ?, exit_code = ?, ended_at = ?, error = NULL
    WHERE id = ?`,
    verdict, JSON.stringify(rb), buildSeconds, Math.max(runSeconds, 0), 0, nowIso(), runId);

  return {
    verdict, build_seconds: buildSeconds, run_seconds: Math.max(runSeconds, 0), exit_code: 0,
    online_checks: online, issues, evidence_ids: evidenceIds,
    files_scanned: files.length,
    has_readme: files.some(f => f.path === 'README.md'),
    has_install_doc: files.some(f => f.path === 'README.md' && /install|安装|quick start|快速开始/i.test(f.content)),
  };
}
