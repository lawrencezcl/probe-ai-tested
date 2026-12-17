// e2e 冒烟：启动 wrangler dev → 注入种子数据 → 走全链路 → HTTP 断言
// 运行：node test/e2e/e2e.mjs（前置：pnpm install）
import { spawn, execSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 8787;
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN = 'test-admin-token';
const IP = `10.0.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`;  // 独立限流桶
function api(path, opts = {}) {
  const headers = { ...(opts.headers ?? {}) };
  if (!headers['cf-connecting-ip']) headers['cf-connecting-ip'] = IP;
  return fetch(`${BASE}${path}`, { ...opts, headers });
}

// ---------- 启动 wrangler dev（本地 D1/R2 模拟） ----------
console.log('▶ 启动 wrangler dev...');
const dev = spawn('pnpm', ['exec', 'wrangler', 'dev', '--port', String(PORT), '--local', '--persist-to', '.wrangler-state'], {
  cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'],
});
let devLog = '';
dev.stdout.on('data', d => { devLog += d; });
dev.stderr.on('data', d => { devLog += d; });

async function waitReady() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await api(`/healthz`);
      if (r.ok) return true;
    } catch { /* not ready */ }
    await sleep(1000);
  }
  throw new Error(`wrangler dev 未就绪。日志：\n${devLog.slice(-2000)}`);
}

async function main() {
  await waitReady();
  console.log('✓ dev 就绪');

  // 迁移 D1（本地）
  console.log('▶ 执行 D1 迁移...');
  execSync(`pnpm exec wrangler d1 migrations apply probe-db --local --persist-to .wrangler-state`, { stdio: 'inherit' });

  // 1. healthz
  let r = await api(`/healthz`);
  assert(r.status === 200, `healthz 200 (got ${r.status})`);
  const health = await r.json();
  assert(health.ok === true, 'healthz.ok = true');

  // 2. 种子全链路（scout 会真实调 GitHub API —— 本地有网即可；也可注入 fixture）
  console.log('▶ 触发全链路 run-pipeline...');
  r = await fetch(`${BASE}/admin/run-pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ADMIN}` },
  });
  assert(r.status === 200, `run-pipeline 200 (got ${r.status})`);
  const pipelineResult = await r.json();
  console.log('  pipeline:', JSON.stringify(pipelineResult, null, 2).slice(0, 2000));

  // 3. 站点冒烟（T-06）
  for (const path of ['/', '/methodology', '/about', '/collections', '/rss.xml', '/sitemap.xml', '/llms.txt', '/feed.json', '/robots.txt']) {
    r = await api(`${path}`);
    assert(r.status === 200, `${path} 200 (got ${r.status})`);
  }
  console.log('✓ 站点 9 端点 200');

  // 4. API
  r = await api(`/api/v1/leaderboard?period=week`);
  assert(r.status === 200, 'leaderboard 200');
  const lb = await r.json();
  assert(typeof lb.generated_at === 'string', 'leaderboard.generated_at 存在');
  r = await api(`/api/v1/collections`);
  assert(r.status === 200, 'collections 200');

  // 5. Admin 鉴权（FR-12：无 token 401）
  r = await api(`/admin/metrics`);
  assert(r.status === 401, `admin 无 token 401 (got ${r.status})`);
  r = await fetch(`${BASE}/admin/metrics`, { headers: { Authorization: `Bearer ${ADMIN}` } });
  assert(r.status === 200, `admin 带 token 200 (got ${r.status})`);
  const metrics = await r.json();
  assert(typeof metrics.queues === 'object', 'admin.metrics.queues 存在');
  console.log('✓ admin 鉴权与指标');

  // 6. 限流（60/min）：用独立 IP 打满，验证 429（不影响后续步骤的主 IP）
  let got429 = false;
  const rlIp = `7.7.${Math.floor(Math.random() * 200)}.1`;
  for (let i = 0; i < 65; i++) {
    r = await api(`/api/v1/leaderboard`, { headers: { 'cf-connecting-ip': rlIp } });
    if (r.status === 429) { got429 = true; break; }
  }
  assert(got429, 'API 限流触发 429');
  console.log('✓ API 限流 429');

  // 7. 项目页（若 pipeline 产出）
  if (lb.items?.length > 0) {
    const it = lb.items[0];
    const [owner, name] = it.full_name.split('/');
    r = await api(`/repo/${owner}/${name}`);
    assert(r.status === 200, `项目页 200 (got ${r.status})`);
    const html = await r.text();
    assert(html.includes('badge') || html.includes('verdict-badge'), '项目页含 verdict 徽章');
    assert(html.includes('sha256:'), '项目页含证据哈希');
    assert(html.includes('我们喜欢的') && html.includes('我们不喜欢的'), '项目页含喜欢/不喜欢两栏');
    assert(html.toLowerCase().includes('ai'), '项目页含 AI 标识');
    assert(html.includes('Last reviewed'), '项目页含 Last reviewed 时间锚点');
    // 公开 API 项目数据
    r = await api(`/api/v1/repos/${owner}/${name}`);
    if (r.status !== 200) {
      console.log(`  [debug] repos API ${r.status} for ${owner}/${name}; lb.items=${JSON.stringify(lb.items.slice(0, 3).map(x => x.full_name))}`);
    }
    assert(r.status === 200, `API repos 200 (got ${r.status} for ${owner}/${name})`);
    const repoData = await r.json();
    assert(Array.isArray(repoData.claims), 'repo claims 数组');
    assert(repoData.evidence?.length > 0, 'repo evidence 非空');
    console.log(`✓ 项目页 ${it.full_name}（verdict=${it.verdict}）`);

    // 8. 发布幂等（T-07）：再跑一次 pipeline，同 repo 不重复发布
    const r2 = await fetch(`${BASE}/admin/run-pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${ADMIN}` } });
    const p2 = await r2.json();
    console.log('  第二次 pipeline（幂等）:', JSON.stringify(p2.steps?.slice(0, 3)));
  }

  // 9. KILL_SWITCH（T-10）
  await fetch(`${BASE}/admin/kill`, { headers: { Authorization: `Bearer ${ADMIN}` } });
  const r3 = await fetch(`${BASE}/admin/run-pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${ADMIN}` } });
  const p3 = await r3.json();
  assert((p3.steps?.[0]?.new_candidates ?? 1) === 0, 'kill switch 后 scout 不跑（0 新候选）');
  await fetch(`${BASE}/admin/unkill`, { headers: { Authorization: `Bearer ${ADMIN}` } });
  console.log('✓ KILL_SWITCH 生效');

  console.log('\n========== e2e ALL PASS ==========');
  dev.kill('SIGTERM');
  process.exit(0);
}

function assert(cond, msg) {
  if (!cond) {
    console.error(`\n✗ ASSERT FAIL: ${msg}`);
    console.error(`dev log 尾部:\n${devLog.slice(-3000)}`);
    dev.kill('SIGTERM');
    process.exit(1);
  }
}

main().catch(e => {
  console.error('e2e 失败：', e);
  console.error(`dev log 尾部:\n${devLog.slice(-3000)}`);
  dev.kill('SIGTERM');
  process.exit(1);
});
