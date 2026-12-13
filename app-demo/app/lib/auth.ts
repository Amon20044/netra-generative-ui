/**
 * Email codes verify new accounts and password changes. Both sign-in paths issue the same opaque session.
 * Sessions are opaque random tokens in an HttpOnly cookie; MCP connectors use bearer keys (`nk_live_…`) or OAuth access tokens
 * (`nk_oat_…`). Only SHA-256 hashes of codes, sessions and keys are stored. Usage is counted per account and day; product events carry
 * no email, prompt or model output.
 */
import { cloudBindings, json, now, randomToken, requireDb, sameHex, sha256, today, type D1Like, type EmailBinding } from './cloud-db';
import { envInt, envString } from './server-env';

import { hashPassword, passwordAccount, storePassword, validPassword, type PasswordHash } from './password';

export const SESSION_COOKIE = 'netra_session';
const SESSION_DAYS = 30;
const CODE_TTL_MS = 10 * 60_000;
const CODE_ATTEMPTS = 5;
const SENDS_PER_HOUR = 5;
const RESEND_AFTER_MS = 30_000;
export const MAX_KEYS = 20;

export interface Account { id: string; email: string; plan: string; createdAt: number; via: 'session' | 'key' | 'oauth'; scopes: string[] }
export class AuthError extends Error {
  constructor(message: string, public status = 400, public code = 'invalid_request', public extra: Record<string, unknown> = {}) { super(message); }
}
export const authErrorResponse = (error: unknown) => error instanceof AuthError
  ? json({ error: error.message, code: error.code, ...error.extra }, error.status)
  : json({ error: 'Something went wrong. Try again.', code: 'server_error' }, 500);

export function normalizeEmail(raw: unknown): string {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@<>()[\]\\,;:"]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(email)) {
    throw new AuthError('Enter a valid email address.', 400, 'invalid_email');
  }
  return email;
}

async function pepper(): Promise<string> {
  return (await envString('AUTH_SECRET')) || 'netra-local-pepper';
}
const emailHash = async (email: string) => sha256(`netra-email:${email}`);

/** A uniform six-digit code (rejection sampling, no modulo bias). */
export function sixDigits(): string {
  const limit = 4_294_000_000; // largest multiple of 1e6 below 2^32
  for (;;) {
    const [n] = crypto.getRandomValues(new Uint32Array(1));
    if (n! < limit) return String(n! % 1_000_000).padStart(6, '0');
  }
}

export function signInEmail(code: string, origin: string): { subject: string; text: string; html: string } {
  const host = new URL(origin).host;
  const text = `Your Netra sign-in code is ${code}\n\nIt expires in 10 minutes. If you did not ask for it, ignore this email: nobody can sign in without the code.\n\n${host}`;
  const html = `<!doctype html><html><body style="margin:0;background:#0d0d0c;font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif;color:#f4f1ea">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="440" cellpadding="0" cellspacing="0" style="max-width:440px;background:#171715;border:1px solid #2a2a26;border-radius:16px">
<tr><td style="padding:32px 32px 8px;font-size:15px;letter-spacing:.08em;text-transform:uppercase;color:#ff9b6b;font-weight:600">Netra</td></tr>
<tr><td style="padding:8px 32px 0;font-size:22px;font-weight:600">Your sign-in code</td></tr>
<tr><td style="padding:20px 32px"><div style="font:600 38px/1.1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.32em;background:#0d0d0c;border:1px solid #2a2a26;border-radius:12px;padding:18px 0;text-align:center;color:#ffffff">${code}</div></td></tr>
<tr><td style="padding:0 32px 28px;font-size:14px;line-height:1.6;color:#b9b4a8">It expires in 10 minutes. If you did not ask for it, ignore this email: nobody can sign in without the code.</td></tr>
</table><p style="font-size:12px;color:#77736a;margin:18px 0 0">${host}</p></td></tr></table></body></html>`;
  return { subject: `${code} is your Netra sign-in code`, text, html };
}

/** Sends a code. Returns `devCode` only when no mail binding exists and NETRA_DEV_OTP=1 (local development). */
export async function startEmailSignIn(rawEmail: unknown, origin: string, mailer?: EmailBinding | null): Promise<{ sent: true; retryAfter: number; devCode?: string }> {
  const email = normalizeEmail(rawEmail);
  const db = await requireDb();
  if (db instanceof Response) throw new AuthError('Accounts are not available on this server.', 503, 'storage_unavailable');
  const mail = mailer === undefined ? (await cloudBindings()).email : mailer;
  const devOtp = mailer === null && !mail && process.env.NODE_ENV === 'development' && process.env.NETRA_DEV_OTP === '1';
  if (!mail && !devOtp) throw new AuthError('Email sign-in is not configured on this server.', 503, 'email_unavailable');

  const id = await emailHash(email);
  const t = now();
  const row = await db.prepare('SELECT expires_at, window_start, sends FROM otp_codes WHERE email_hash = ?').bind(id).first<{ expires_at: number; window_start: number; sends: number }>();
  const lastSent = row ? row.expires_at - CODE_TTL_MS : 0;
  if (row && t - lastSent < RESEND_AFTER_MS) {
    throw new AuthError('A code was just sent. Wait a few seconds before asking for another.', 429, 'too_soon', { retryAfter: Math.ceil((RESEND_AFTER_MS - (t - lastSent)) / 1000) });
  }
  const inWindow = row && t - row.window_start < 3_600_000;
  if (inWindow && row.sends >= SENDS_PER_HOUR) {
    throw new AuthError('Too many codes for this address. Try again within the hour.', 429, 'too_many_codes', { retryAfter: Math.ceil((row.window_start + 3_600_000 - t) / 1000) });
  }
  const code = sixDigits();
  const codeHash = await sha256(`${await pepper()}:${id}:${code}`);
  await db.prepare('INSERT INTO otp_codes (email_hash, code_hash, expires_at, attempts, window_start, sends) VALUES (?, ?, ?, 0, ?, 1) ON CONFLICT (email_hash) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, window_start = ?, sends = ?')
    .bind(id, codeHash, t + CODE_TTL_MS, t, inWindow ? row.window_start : t, inWindow ? row.sends + 1 : 1).run();
  if (mail) {
    const from = (await envString('EMAIL_FROM')) || 'login@netra.heyamon.com';
    const message = signInEmail(code, origin);
    try {
      await mail.send({ to: email, from: { email: from, name: 'Netra' }, ...message });
    } catch (error) {
      await db.prepare('DELETE FROM otp_codes WHERE email_hash = ?').bind(id).run();
      const reason = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : 'send_failed';
      await track(`email:${id.slice(0, 16)}`, 'auth.code_failed', { reason });
      throw new AuthError('We could not send the email. Check the address and try again.', 502, 'email_failed');
    }
  }
  await track(`email:${id.slice(0, 16)}`, 'auth.code_sent', { resend: Boolean(inWindow) });
  return { sent: true, retryAfter: RESEND_AFTER_MS / 1000, ...(devOtp ? { devCode: code } : {}) };
}

export async function verifyEmailCode(rawEmail: unknown, rawCode: unknown, deviceOwner?: string | null, password?: unknown, source?: unknown): Promise<{ account: Account; token: string; firstTime: boolean }> {
  const email = normalizeEmail(rawEmail);
  const code = typeof rawCode === 'string' ? rawCode.replace(/\D/g, '') : '';
  if (code.length !== 6) throw new AuthError('Enter the six-digit code from the email.', 400, 'invalid_code');
  const db = await requireDb();
  if (db instanceof Response) throw new AuthError('Accounts are not available on this server.', 503, 'storage_unavailable');
  const id = await emailHash(email);
  const t = now();
  const row = await db.prepare('SELECT code_hash, expires_at, attempts, window_start, sends FROM otp_codes WHERE email_hash = ?').bind(id).first<{ code_hash: string; expires_at: number; attempts: number; window_start: number; sends: number }>();
  if (!row || row.expires_at < t) throw new AuthError('That code has expired. Ask for a new one.', 400, 'code_expired');
  if (row.attempts >= CODE_ATTEMPTS) {
    await db.prepare('DELETE FROM otp_codes WHERE email_hash = ?').bind(id).run();
    throw new AuthError('Too many wrong codes. Ask for a new one.', 429, 'too_many_attempts');
  }
  if (!sameHex(row.code_hash, await sha256(`${await pepper()}:${id}:${code}`))) {
    await db.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE email_hash = ?').bind(id).run();
    await track(`email:${id.slice(0, 16)}`, 'auth.code_wrong', { attempt: row.attempts + 1 });
    throw new AuthError('That code is not right. Check the latest email.', 400, 'wrong_code', { attemptsLeft: CODE_ATTEMPTS - row.attempts - 1 });
  }
  if (password !== undefined && !validPassword(password)) throw new AuthError('Use 15 to 256 characters for your password.');
  // Hash before spending the code: if hashing fails, the reader can simply try again with the same code.
  const hashed = validPassword(password) ? await hashPassword(password) : null;
  const consumed = await db.prepare('DELETE FROM otp_codes WHERE email_hash = ? AND code_hash = ? AND attempts < ? AND expires_at > ?')
    .bind(id,row.code_hash,CODE_ATTEMPTS,now()).run();
  if (!consumed.meta?.changes) throw new AuthError('Ask for a fresh code.',400,'code_expired');
  try {
    return await finishSignIn(db, email, t, hashed, source, deviceOwner);
  } catch (error) {
    // Nothing was signed in: give the code back so the same email still works on a retry.
    await db.prepare('INSERT INTO otp_codes (email_hash, code_hash, expires_at, attempts, window_start, sends) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (email_hash) DO NOTHING')
      .bind(id, row.code_hash, row.expires_at, row.attempts, row.window_start, row.sends).run().catch(() => {});
    throw error;
  }
}

async function finishSignIn(db: D1Like, email: string, t: number, hashed: PasswordHash | null, source: unknown, deviceOwner?: string | null) {
  let account = await db.prepare('SELECT id, email, plan, created_at FROM accounts WHERE email = ?').bind(email).first<{ id: string; email: string; plan: string; created_at: number }>();
  const firstTime = !account;
  if (!account) {
    account = { id: `acct_${randomToken(20)}`, email, plan: 'free', created_at: t };
    await db.prepare('INSERT INTO accounts (id, email, created_at, verified_at, last_login_at, plan) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING').bind(account.id, email, t, t, t, 'free').run();
    account = (await db.prepare('SELECT id, email, plan, created_at FROM accounts WHERE email = ?').bind(email).first<{ id: string; email: string; plan: string; created_at: number }>())!;
  } else {
    await db.prepare('UPDATE accounts SET last_login_at = ?, verified_at = COALESCE(verified_at, ?) WHERE id = ?').bind(t, t, account.id).run();
  }
  if (hashed) await storePassword(db,account.id,hashed,firstTime ? source : null);
  return issueSession(db,account,firstTime,deviceOwner);
}

export async function signInWithPassword(rawEmail: unknown, password:unknown, deviceOwner?:string|null) {
  const db=await requireDb();
  if(db instanceof Response) throw new AuthError("Accounts are unavailable.",503);
  const account=await passwordAccount(db,normalizeEmail(rawEmail),password);
  if(!account) throw new AuthError("Check your password or reset it by email.",401,"invalid_credentials");
  return issueSession(db, account, false, deviceOwner);
}

async function issueSession(db:D1Like,account:{id:string;email:string;plan:string;created_at:number},firstTime:boolean,deviceOwner?:string|null) {
  const t=now();
  const token = `ns_${randomToken(43)}`;
  await db.prepare('INSERT INTO sessions (id_hash, account_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)').bind(await sha256(token), account.id, t, t + SESSION_DAYS * 86_400_000, t).run();
  // Chats saved on this device before signing in move to the account.
  let claimed = 0;
  if (deviceOwner && deviceOwner.startsWith('dev:')) {
    const owner = `acct:${account.id}`;
    const [moved] = await db.batch([
      db.prepare('UPDATE chats SET owner = ? WHERE owner = ?').bind(owner, deviceOwner),
      db.prepare('UPDATE canvases SET owner = ? WHERE owner = ?').bind(owner, deviceOwner),
    ]);
    claimed = moved?.meta?.changes ?? 0;
  }
  if (firstTime) await track(`acct:${account.id}`, 'auth.signup', {});
  await track(`acct:${account.id}`, 'auth.signin', { first: firstTime, claimed });
  return { account: { id: account.id, email: account.email, plan: account.plan, createdAt: account.created_at, via: 'session' as const, scopes: ['workspace', 'generate'] }, token, firstTime };
}

export function sessionCookie(token: string, request: Request, maxAgeSec = SESSION_DAYS * 86_400): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
}
export const clearedSessionCookie = (request: Request) => sessionCookie('', request, 0);

function cookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=') || null;
  }
  return null;
}

function bearer(request: Request): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') || '');
  return m?.[1] ?? null;
}

/** The signed-in account: a bearer key or OAuth token first, then the session cookie (unless `bearerOnly`). */
export async function accountFromRequest(request: Request, options: { bearerOnly?: boolean } = {}): Promise<Account | null> {
  const { db } = await cloudBindings();
  if (!db) return null;
  const t = now();
  const token = bearer(request);
  if (token && /^nk_(live|oat)_[A-Za-z0-9]{20,64}$/.test(token)) {
    const row = await db.prepare('SELECT k.id, k.kind, k.scopes, k.expires_at, k.last_used_at, a.id AS account_id, a.email, a.plan, a.created_at FROM api_keys k JOIN accounts a ON a.id = k.account_id WHERE k.key_hash = ? AND k.revoked_at IS NULL')
      .bind(await sha256(token)).first<{ id: string; kind: string; scopes: string; expires_at: number | null; last_used_at: number | null; account_id: string; email: string; plan: string; created_at: number }>();
    if (!row || (row.expires_at !== null && row.expires_at < t)) return null;
    if (!row.last_used_at || t - row.last_used_at > 300_000) await db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').bind(t, row.id).run();
    return { id: row.account_id, email: row.email, plan: row.plan, createdAt: row.created_at, via: row.kind === 'oauth' ? 'oauth' : 'key', scopes: row.scopes.split(/\s+/).filter(Boolean) };
  }
  if (options.bearerOnly) return null;
  const session = cookie(request, SESSION_COOKIE);
  if (!session || !/^ns_[A-Za-z0-9]{43}$/.test(session)) return null;
  const idHash = await sha256(session);
  const row = await db.prepare('SELECT s.expires_at, s.last_seen_at, a.id, a.email, a.plan, a.created_at FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.id_hash = ?')
    .bind(idHash).first<{ expires_at: number; last_seen_at: number; id: string; email: string; plan: string; created_at: number }>();
  if (!row || row.expires_at < t) return null;
  if (t - row.last_seen_at > 3_600_000) await db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id_hash = ?').bind(t, idHash).run();
  return { id: row.id, email: row.email, plan: row.plan, createdAt: row.created_at, via: 'session', scopes: ['workspace', 'generate'] };
}

export async function signOut(request: Request): Promise<void> {
  const session = cookie(request, SESSION_COOKIE);
  const { db } = await cloudBindings();
  if (session && db) await db.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(await sha256(session)).run();
}

/** Cloud owner key: the account when signed in, else the hashed per-browser device id. */
export async function ownerFor(request: Request, account?: Account | null): Promise<string | null> {
  const signedIn = account === undefined ? await accountFromRequest(request) : account;
  const expected = request.headers.get("X-Netra-Account");
  if (expected && signedIn?.id !== expected) return null;
  if (signedIn) return `acct:${signedIn.id}`;
  const device = request.headers.get('X-Device-Id') || '';
  return /^[A-Za-z0-9_-]{16,128}$/.test(device) ? `dev:${(await sha256(`netra-device:${device}`)).slice(0, 40)}` : null;
}

// ---- Connector keys ----

export interface KeyInfo { id: string; name: string; kind: string; prefix: string; scopes: string; createdAt: number; lastUsedAt: number | null; expiresAt: number | null; clientName?: string | null }

export async function listKeys(db: D1Like, accountId: string): Promise<KeyInfo[]> {
  const { results = [] } = await db.prepare("SELECT k.id, k.name, k.kind, k.prefix, k.scopes, k.created_at, k.last_used_at, k.expires_at, c.name AS client_name FROM api_keys k LEFT JOIN oauth_clients c ON c.client_id = k.client_id WHERE k.account_id = ? AND k.revoked_at IS NULL AND (k.kind = 'key' OR k.expires_at > ? OR k.refresh_hash IS NOT NULL) ORDER BY k.created_at DESC LIMIT 100")
    .bind(accountId, now()).all<{ id: string; name: string; kind: string; prefix: string; scopes: string; created_at: number; last_used_at: number | null; expires_at: number | null; client_name: string | null }>();
  return results.map((r) => ({ id: r.id, name: r.name, kind: r.kind, prefix: r.prefix, scopes: r.scopes, createdAt: r.created_at, lastUsedAt: r.last_used_at, expiresAt: r.expires_at, clientName: r.client_name }));
}

export async function createKey(db: D1Like, accountId: string, rawName: unknown, rawScopes?: unknown): Promise<{ key: KeyInfo; token: string }> {
  const name = (typeof rawName === 'string' ? rawName.trim() : '').replace(/[\u0000-\u001f]/g, '').slice(0, 60) || 'Connector';
  const scopes = Array.isArray(rawScopes) && rawScopes.length ? rawScopes.filter((s) => s === 'workspace' || s === 'generate') : ['workspace', 'generate'];
  if (!scopes.length) throw new AuthError('Choose at least one scope.', 400, 'invalid_scope');
  const count = await db.prepare("SELECT COUNT(*) AS n FROM api_keys WHERE account_id = ? AND kind = 'key' AND revoked_at IS NULL").bind(accountId).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_KEYS) throw new AuthError(`You can keep ${MAX_KEYS} keys. Revoke one first.`, 409, 'too_many_keys');
  const token = `nk_live_${randomToken(40)}`;
  const id = `key_${randomToken(12)}`;
  const t = now();
  await db.prepare("INSERT INTO api_keys (id, account_id, name, kind, prefix, key_hash, scopes, created_at) VALUES (?, ?, ?, 'key', ?, ?, ?, ?)")
    .bind(id, accountId, name, token.slice(0, 12), await sha256(token), scopes.join(' '), t).run();
  await track(`acct:${accountId}`, 'connector.key_created', { scopes: scopes.join(' ') });
  return { key: { id, name, kind: 'key', prefix: token.slice(0, 12), scopes: scopes.join(' '), createdAt: t, lastUsedAt: null, expiresAt: null }, token };
}

export async function revokeKey(db: D1Like, accountId: string, id: unknown): Promise<boolean> {
  if (typeof id !== 'string' || !/^key_[A-Za-z0-9]{12}$/.test(id)) return false;
  const result = await db.prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND account_id = ? AND revoked_at IS NULL').bind(now(), id, accountId).run();
  const ok = (result.meta?.changes ?? 0) > 0;
  if (ok) await track(`acct:${accountId}`, 'connector.key_revoked', {});
  return ok;
}

// ---- Usage ----

export type UsageKind = 'generate' | 'mcp' | 'studio';
export async function usageLimits(): Promise<Record<UsageKind, number>> {
  return {
    generate: await envInt('ACCOUNT_DAILY_GENERATIONS', 100, 1, 100_000),
    mcp: await envInt('ACCOUNT_DAILY_MCP_CALLS', 2000, 1, 1_000_000),
    studio: await envInt('ACCOUNT_DAILY_STUDIO_EDITS', 200, 1, 100_000),
  };
}

/** Counts one unit if the account is under its daily limit. Atomic: one UPSERT whose update only applies below the limit. */
export async function consumeUsage(db: D1Like, accountId: string, kind: UsageKind, limit?: number): Promise<{ allowed: boolean; used: number; limit: number }> {
  const max = limit ?? (await usageLimits())[kind];
  const row = await db.prepare('INSERT INTO usage_daily (account_id, day, kind, count) VALUES (?, ?, ?, 1) ON CONFLICT (account_id, day, kind) DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count')
    .bind(accountId, today(), kind, max).first<{ count: number }>();
  if (row) return { allowed: true, used: row.count, limit: max };
  return { allowed: false, used: max, limit: max };
}

export async function refundUsage(db: D1Like, accountId: string, kind: UsageKind): Promise<void> {
  await db.prepare('UPDATE usage_daily SET count = MAX(count - 1, 0) WHERE account_id = ? AND day = ? AND kind = ?').bind(accountId, today(), kind).run();
}

export async function usageToday(db: D1Like, accountId: string): Promise<Record<UsageKind, { used: number; limit: number }>> {
  const limits = await usageLimits();
  const { results = [] } = await db.prepare('SELECT kind, count FROM usage_daily WHERE account_id = ? AND day = ?').bind(accountId, today()).all<{ kind: UsageKind; count: number }>();
  const used = Object.fromEntries(results.map((r) => [r.kind, r.count]));
  return Object.fromEntries((Object.keys(limits) as UsageKind[]).map((k) => [k, { used: used[k] ?? 0, limit: limits[k] }])) as Record<UsageKind, { used: number; limit: number }>;
}

// ---- Product analytics ----

/** One row per event. Props are flat primitives (12 keys, strings to 120 chars); never put an email, prompt or answer here. */
export async function track(actor: string, type: string, props: Record<string, unknown> = {}): Promise<void> {
  try {
    const { db } = await cloudBindings();
    if (!db) return;
    const clean: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(props).slice(0, 12)) {
      if (typeof v === 'number' && Number.isFinite(v)) clean[k.slice(0, 40)] = v;
      else if (typeof v === 'boolean') clean[k.slice(0, 40)] = v;
      else if (typeof v === 'string') clean[k.slice(0, 40)] = v.slice(0, 120);
    }
    await db.prepare('INSERT INTO events (ts, actor, type, props) VALUES (?, ?, ?, ?)').bind(now(), actor.slice(0, 64), type.slice(0, 48), JSON.stringify(clean)).run();
  } catch { /* analytics never breaks a request */ }
}

export async function requireAccount(request: Request, options: { bearerOnly?: boolean } = {}): Promise<{ db: D1Like; account: Account } | Response> {
  const db = await requireDb();
  if (db instanceof Response) return db;
  const account = await accountFromRequest(request, options);
  if (!account) return json({ error: 'Sign in first.', code: 'auth_required' }, 401);
  return { db, account };
}
