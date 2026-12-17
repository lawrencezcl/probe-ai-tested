// 调度与任务幂等：task_state 作为分布式锁 + 流水线编排器
import type { Env } from '../types.ts';
import { all, one, run } from './db.ts';
import { nowIso, uuid } from '../types.ts';

// 尝试获取调度锁（同一 cron 周期内不重复执行；可选 TTL 毫秒）
export async function acquireLock(env: Env, key: string, ttlMs = 3600_000): Promise<boolean> {
  const now = Date.now();
  const existing = await one<{ value: string; updated_at: string }>(env, `SELECT value, updated_at FROM task_state WHERE key = ?`, `lock:${key}`);
  if (existing) {
    const age = now - Date.parse(existing.updated_at);
    if (age < ttlMs && existing.value === '1') return false;
  }
  await run(env, `INSERT INTO task_state (key, value, updated_at) VALUES (?, '1', ?)
    ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at`,
    `lock:${key}`, nowIso());
  return true;
}

export async function releaseLock(env: Env, key: string): Promise<void> {
  await run(env, `INSERT INTO task_state (key, value, updated_at) VALUES (?, '0', ?)
    ON CONFLICT(key) DO UPDATE SET value = '0', updated_at = excluded.updated_at`,
    `lock:${key}`, nowIso());
}

// 原子任务领取：从队列按状态拉一批，标记状态防双发（Worker 并发安全靠 D1 单写）
export async function claimBatch(env: Env, from: string, to: string, limit: number): Promise<string[]> {
  const rows = await all(env, `SELECT cd.id FROM candidate cd WHERE cd.status = ? ORDER BY cd.heat DESC LIMIT ?`, from, limit);
  const ids = (rows as any[]).map(r => r.id as string);
  for (const id of ids) {
    await run(env, `UPDATE candidate SET status = ?, updated_at = ? WHERE id = ? AND status = ?`, to, nowIso(), id, from);
  }
  return ids;
}

export async function setState(env: Env, kind: 'candidate' | 'publication', id: string, status: string): Promise<void> {
  if (kind === 'candidate') {
    await run(env, `UPDATE candidate SET status = ?, updated_at = ? WHERE id = ?`, status, nowIso(), id);
  } else {
    await run(env, `UPDATE publication SET status = ? WHERE id = ?`, status, id);
  }
}

export async function recordIncident(env: Env, kind: string, severity: 'critical' | 'warning' | 'info' | 'medium' | 'low', detail: Record<string, unknown>): Promise<void> {
  await run(env, `INSERT INTO incident (id, kind, severity, detail, created_at) VALUES (?, ?, ?, ?, ?)`,
    uuid(), kind, severity, JSON.stringify(detail), nowIso());
}

// 成本记录与熔断判断（FR-13）
export async function budgetCheck(env: Env, kind: string, usedNow: number, cap: number): Promise<{ stop: boolean; degraded: boolean }> {
  const day = todayLocal();
  const row = await one<{ used: number }>(env, `SELECT used FROM budget WHERE day = ? AND kind = ?`, day, kind);
  const used = (row?.used ?? 0) + usedNow;
  await run(env, `INSERT INTO budget (day, kind, used, cap) VALUES (?, ?, ?, ?)
    ON CONFLICT(day, kind) DO UPDATE SET used = excluded.used`, day, kind, used, cap);
  if (cap > 0 && used >= cap) return { stop: true, degraded: true };
  if (cap > 0 && used >= cap * 0.8) return { stop: false, degraded: true };
  return { stop: false, degraded: false };
}

export function todayLocal(): string {
  const tz = 'Asia/Shanghai';
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, dateStyle: 'short' }).format(new Date()); }
  catch { return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10); }
}
