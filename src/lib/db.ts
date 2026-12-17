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

// R2 上传证据/发布包，返回对象 key
export async function putObject(env: Env, key: string, body: string | Uint8Array, contentType: string): Promise<void> {
  await env.BUCKET.put(key, body as any, { httpMetadata: { contentType } });
}

export async function getObjectText(env: Env, key: string): Promise<string | null> {
  const obj = await env.BUCKET.get(key);
  if (!obj) return null;
  return obj.text();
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
