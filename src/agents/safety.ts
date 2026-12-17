// SafetyAgent 静态安全预检（FR-03）：浅克隆阅读 → 规则扫描 + 可选 LLM 复核
// Cloudflare 适配：无 Docker 沙箱，永不执行仓库代码，只做静态读取。
import { nowIso, uuid } from '../types.ts';
import { run, one } from '../lib/db.ts';
import { recordIncident } from '../lib/scheduler.ts';
import type { Env } from '../types.ts';

export interface ScanTarget { full_name: string; default_branch: string; }
export interface ScanResult {
  verdict: 'safe' | 'unsafe' | 'blocked_pending';
  reasons: string[];
  scannedFiles: string[];
  license: string;
}

// 危险模式（PRD FR-03；命中 ≥1 高置信或 ≥2 中置信 → unsafe）
export const HIGH_CONFIDENCE_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: 'curl_pipe_sh', re: /curl\s+[^\n]*\|\s*(sudo\s+)?(ba)?sh\b|wget\s+[^\n]*\|\s*(sudo\s+)?(ba)?sh\b/i },
  { name: 'base64_decode_exec', re: /echo\s+['"][A-Za-z0-9+/=]{40,}['"]\s*\|\s*base64\s+(-d|-D|--decode)/i },
  { name: 'reverse_shell', re: /(bash|sh|nc|ncat|socat)\s+-i\s+[\d.]+\s+\d+|\/dev\/tcp\/[\d.]+\/\d+|mkfifo[^\n]*;\s*cat[^\n]*\|\/bin\/(ba)?sh/i },
  { name: 'rm_rf_root', re: /rm\s+-rf\s+(\/|\/\*|\$HOME|~\/?\s*$|\*)/ },
  { name: 'cloud_metadata_probe', re: /169\.254\.169\.254|metadata\.google\.internal/i },
  { name: 'crypto_miner', re: /(stratum\+tcp|xmrig|pool\.minexmr|coinhive|minergate)/i },
  { name: 'ssh_key_exfil', re: /(cat|cp|scp)\s+[^\n]*(\.ssh\/id_rsa|authorized_keys)/i },
];

export const MEDIUM_CONFIDENCE_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: 'obfuscated_env_send', re: /eval\s*\(\s*['"][A-Za-z0-9+/=]{60,}/i },
  { name: 'curl_config_remote', re: /curl[^\n]*(\.sh|\.py|\.pl)\b[^\n]*(>\s*\/dev\/(null|tmp))/i },
  { name: 'chmod_777_root', re: /chmod\s+777\s+\// },
  { name: 'dd_to_disk', re: /dd\s+[^\n]*of=\/dev\/(sd|disk|nvme)/i },
  { name: 'systemd_drop_exec', re: /\/etc\/systemd\/system\/[^\n]*ExecStart=.*http/i },
];

// 品类黑名单（PRD 12.3 内容红线）
export const CATEGORY_BLOCKLIST = ['破解', '翻墙', '外挂', '赌博', '色情', '破解版', 'vpn', 'bypass', 'crack', 'keygen', 'gfw', 'adult'];

export function scanText(filename: string, text: string): { hits: Array<{ severity: 'high' | 'medium'; name: string; file: string }> } {
  const hits: Array<{ severity: 'high' | 'medium'; name: string; file: string }> = [];
  for (const p of HIGH_CONFIDENCE_PATTERNS) {
    if (p.re.test(text)) hits.push({ severity: 'high', name: p.name, file: filename });
  }
  for (const p of MEDIUM_CONFIDENCE_PATTERNS) {
    if (p.re.test(text)) hits.push({ severity: 'medium', name: p.name, file: filename });
  }
  return { hits };
}

export function decideVerdict(hits: Array<{ severity: 'high' | 'medium' }>): 'safe' | 'unsafe' | 'blocked_pending' {
  const high = hits.filter(h => h.severity === 'high').length;
  const medium = hits.filter(h => h.severity === 'medium').length;
  if (high >= 1) return 'unsafe';
  if (medium >= 2) return 'unsafe';
  if (medium === 1) return 'blocked_pending';  // 中置信单项 → 不执行，挂起（PRD 11.4）
  return 'safe';
}

export function categoryBlocked(texts: string[]): boolean {
  const joined = texts.join(' ').toLowerCase();
  return CATEGORY_BLOCKLIST.some(w => joined.includes(w.toLowerCase()));
}

// 主入口：抓取仓库关键文件（package.json/Dockerfile/README/脚本），静态扫描
export const SCAN_FILES = ['package.json', 'Dockerfile', 'docker-compose.yml', 'README.md', 'setup.py', 'Makefile', 'install.sh', 'requirements.txt', 'pyproject.toml'];

export async function fetchRepoFiles(fullName: string, branch: string, token?: string): Promise<Array<{ path: string; content: string }>> {
  const headers: Record<string, string> = { 'User-Agent': 'probe-lab' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const out: Array<{ path: string; content: string }> = [];
  for (const f of SCAN_FILES) {
    try {
      const r = await fetch(`https://raw.githubusercontent.com/${fullName}/${branch}/${f}`, { headers });
      if (r.ok) out.push({ path: f, content: await r.text() });
    } catch { /* 网络错误视为文件缺失 */ }
  }
  return out;
}

export async function runSafety(env: Env, candidateId: string, fullName: string, branch: string): Promise<ScanResult> {
  const files = await fetchRepoFiles(fullName, branch, env.GITHUB_TOKEN);
  const allHits: Array<{ severity: 'high' | 'medium'; name: string; file: string }> = [];
  for (const f of files) {
    const { hits } = scanText(f.path, f.content);
    allHits.push(...hits);
  }
  // 类别黑名单基于 README/描述
  const readme = files.find(f => f.path === 'README.md')?.content ?? '';
  const license = 'unknown';
  let verdict = decideVerdict(allHits);
  if (verdict === 'safe' && categoryBlocked([readme])) verdict = 'unsafe';
  const result: ScanResult = {
    verdict, reasons: allHits.map(h => `${h.severity}:${h.name}@${h.file}`),
    scannedFiles: files.map(f => f.path), license,
  };
  if (verdict === 'unsafe') {
    await recordIncident(env, 'safety_unsafe', 'info', { candidate_id: candidateId, repo: fullName, reasons: result.reasons });
  }
  if (verdict === 'blocked_pending') {
    await recordIncident(env, 'safety_blocked_pending', 'warning', { candidate_id: candidateId, repo: fullName, reasons: result.reasons });
  }
  return result;
}
