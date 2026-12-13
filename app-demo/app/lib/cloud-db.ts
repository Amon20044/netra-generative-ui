/**
 * Cloudflare storage bindings (D1 `DB`, R2 `CANVASES`, Email `EMAIL`) behind small structural interfaces, so the same code runs on
 * Workers and in Node tests (a node:sqlite D1 and an in-memory R2). The schema is applied idempotently once per database per isolate;
 * migrations/ holds the same statements for `wrangler d1 migrations apply`.
 */
import { cloudflareEnv } from './server-env';

export interface D1Result<T = Record<string, unknown>> { results?: T[]; success?: boolean; meta?: { changes?: number; last_row_id?: number } }
export interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}
export interface D1Like { prepare(sql: string): D1Statement; batch(statements: D1Statement[]): Promise<D1Result[]> }
export interface R2ObjectLike { size: number; text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer> }
export interface R2Like {
  head(key: string): Promise<{ size: number } | null>;
  get(key: string): Promise<R2ObjectLike | null>;
  put(key: string, value: string | ArrayBuffer | Uint8Array, options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
}
export interface EmailMessage { to: string; from: string | { email: string; name: string }; subject: string; html?: string; text?: string; headers?: Record<string, string> }
export interface EmailBinding { send(message: EmailMessage): Promise<{ messageId: string }> }
export interface CloudBindings { db: D1Like | null; bucket: R2Like | null; email: EmailBinding | null }

const SCHEMA_SQL = [
  // 0001 cloud store
  "CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, message_count INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0, pages INTEGER NOT NULL DEFAULT 0)",
  'CREATE INDEX IF NOT EXISTS chats_owner_updated ON chats (owner, updated_at DESC)',
  'CREATE TABLE IF NOT EXISTS chat_pages (chat_id TEXT NOT NULL, page INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY (chat_id, page))',
  "CREATE TABLE IF NOT EXISTS canvases (chat_id TEXT NOT NULL, id TEXT NOT NULL, owner TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', sha256 TEXT NOT NULL, bytes INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL, PRIMARY KEY (chat_id, id))",
  'CREATE INDEX IF NOT EXISTS canvases_owner_sha ON canvases (owner, sha256)',
  'CREATE INDEX IF NOT EXISTS canvases_sha ON canvases (sha256)',
  'CREATE TABLE IF NOT EXISTS canvas_versions (chat_id TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL, sha256 TEXT NOT NULL, bytes INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (chat_id, id, version))',
  'CREATE INDEX IF NOT EXISTS canvas_versions_sha ON canvas_versions (sha256)',
  // 0002 accounts
  "CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, verified_at INTEGER, last_login_at INTEGER, plan TEXT NOT NULL DEFAULT 'free')",
  'CREATE TABLE IF NOT EXISTS otp_codes (email_hash TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, window_start INTEGER NOT NULL, sends INTEGER NOT NULL DEFAULT 1)',
  'CREATE TABLE IF NOT EXISTS sessions (id_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS sessions_account ON sessions (account_id)',
  "CREATE TABLE IF NOT EXISTS api_keys (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'key', prefix TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, scopes TEXT NOT NULL DEFAULT 'workspace generate', client_id TEXT, refresh_hash TEXT UNIQUE, created_at INTEGER NOT NULL, expires_at INTEGER, last_used_at INTEGER, revoked_at INTEGER)",
  'CREATE INDEX IF NOT EXISTS api_keys_account ON api_keys (account_id, created_at DESC)',
  'CREATE TABLE IF NOT EXISTS oauth_clients (client_id TEXT PRIMARY KEY, name TEXT NOT NULL, redirect_uris TEXT NOT NULL, created_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS oauth_codes (code_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, account_id TEXT NOT NULL, redirect_uri TEXT NOT NULL, challenge TEXT NOT NULL, scopes TEXT NOT NULL, resource TEXT, expires_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS usage_daily (account_id TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (account_id, day, kind))',
  "CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, actor TEXT NOT NULL, type TEXT NOT NULL, props TEXT NOT NULL DEFAULT '{}')",
  'CREATE INDEX IF NOT EXISTS events_type_ts ON events (type, ts)',
  'CREATE INDEX IF NOT EXISTS events_actor_ts ON events (actor, ts)',
  'CREATE TABLE IF NOT EXISTS account_credentials (account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, salt TEXT NOT NULL, digest TEXT NOT NULL, rounds INTEGER NOT NULL, discovery TEXT, changed_at INTEGER NOT NULL, last_attempt INTEGER NOT NULL DEFAULT 0, failures INTEGER NOT NULL DEFAULT 0)',
];
export const SCHEMA = SCHEMA_SQL;

let override: Partial<CloudBindings> | null = null;
let ready = new WeakSet<object>();

/** Tests (and other hosts) supply their own bindings. Pass null to go back to the Worker's. */
export function setCloudBindings(bindings: Partial<CloudBindings> | null): void {
  override = bindings;
  ready = new WeakSet();
}

export async function cloudBindings(): Promise<CloudBindings> {
  const env = override ? null : await cloudflareEnv();
  const db = override ? override.db ?? null : ((env?.DB as D1Like | undefined) ?? null);
  const bucket = override ? override.bucket ?? null : ((env?.CANVASES as R2Like | undefined) ?? null);
  const email = override ? override.email ?? null : ((env?.EMAIL as EmailBinding | undefined) ?? null);
  if (db && !ready.has(db)) {
    await db.batch(SCHEMA_SQL.map((sql) => db.prepare(sql)));
    ready.add(db);
  }
  return { db, bucket, email };
}

/** The database, or a 503 the caller returns as is. */
export async function requireDb(): Promise<D1Like | Response> {
  const { db } = await cloudBindings();
  return db ?? Response.json({ error: 'Cloud storage is not configured on this server.', code: 'storage_unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}

export const now = () => Date.now();
export const today = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** A random token from 62 symbols (uniform: bytes ≥ 248 are rejected). */
export function randomToken(length = 32): string {
  let out = '';
  while (out.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length * 2));
    for (const b of bytes) if (b < 248 && out.length < length) out += B62[b % 62];
  }
  return out;
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison of two equal-length hex strings. */
export function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
