// DB 工具层：封装 D1 常用操作
import type { Env } from '../types.ts';

export function db(env: Env): D1Database { return env.DB; }

export async function one<T = any>(env: Env, sql: string, ...params: any[]): Promise<T | null> {
  const stmt = db(env).prepare(sql);
  const r = params.length ? stmt.bind(...params) : stmt;
  return (await r.first<T>());
}

export async function all<T = any>(env: Env, sql: string, ...params: any[]): Promise<T[]> {
  const stmt = db(env).prepare(sql);
  const r = params.length ? stmt.bind(...params) : stmt;
  const out = await r.all<T>();
  return out.results ?? [];
}

export async function run(env: Env, sql: string, ...params: any[]): Promise<D1Result> {
  const stmt = db(env).prepare(sql);
  const r = params.length ? stmt.bind(...params) : stmt;
  return r.run();
}

export async function sha256(data: string | ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof Uint8Array ? data : new Uint8Array(data);
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// 对象存储抽象：优先 R2（启用后可用），否则降级 D1 site_cache blob 存储（key/value 够用，证据均为小文本）
export async function putObject(env: Env, key: string, body: string | Uint8Array, contentType: string): Promise<void> {
  if (env.BUCKET) {
    await env.BUCKET.put(key, body as any, { httpMetadata: { contentType } });
    return;
  }
  const text = typeof body === 'string' ? body : new TextDecoder().decode(body);
  await run(env, `INSERT INTO site_cache (key, value, content_type, generated_at) VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, content_type = excluded.content_type`,
    `blob:${key}`, text, contentType);
}

export async function getObjectText(env: Env, key: string): Promise<string | null> {
  if (env.BUCKET) {
    const obj = await env.BUCKET.get(key);
    if (!obj) return null;
    return obj.text();
  }
  const row = await one<{ value: string }>(env, `SELECT value FROM site_cache WHERE key = ?`, `blob:${key}`);
  return row?.value ?? null;
}

// 分页遍历
export async function paged<T = any>(env: Env, sql: string, pageSize: number, params: any[] = []): Promise<T[]> {
  const out: T[] = [];
  let offset = 0;
  for (;;) {
    const rows = await all<T>(env, sql + ` LIMIT ${pageSize} OFFSET ${offset}`, ...params);
    out.push(...rows);
    if (rows.length < pageSize) break;
    offset += pageSize;
  }
  return out;
}
