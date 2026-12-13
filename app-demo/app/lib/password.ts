import { pbkdf2 } from "node:crypto";
import { now, randomToken, sameHex, type D1Like } from "./cloud-db";

// PBKDF2-SHA256 through WebCrypto. 100,000 rounds is the most Cloudflare Workers allows: anything above it throws there, which once
// broke every sign-up after the email code had already been spent.
const ROUNDS = 100_000;
const WEB_MAX = 100_000;
const sources = new Set(["search", "github", "friend", "social", "event", "other"]);
export function validPassword(value: unknown): value is string {
  return typeof value === "string" && Array.from(value).length >= 15 && value.length <= 256;
}

async function derive(password: string, salt: string, rounds: number): Promise<string> {
  if (rounds <= WEB_MAX && globalThis.crypto?.subtle) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: rounds }, key, 256);
    return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  // Older digests made with more rounds (local development only) still verify where Node allows it.
  return new Promise<string>((resolve, reject) => {
    pbkdf2(password, salt, rounds, 32, "sha256", (error, bytes) => {
      if (error) reject(error);
      else resolve(bytes.toString("hex"));
    });
  });
}

export interface PasswordHash { salt: string; digest: string; rounds: number }

/** Hash first, store later: the slow, fallible step happens before anything irreversible (like spending a sign-in code). */
export async function hashPassword(value: string): Promise<PasswordHash> {
  const salt = randomToken(32);
  return { salt, digest: await derive(value, salt, ROUNDS), rounds: ROUNDS };
}

export async function storePassword(db: D1Like, id: string, hash: PasswordHash, source: unknown) {
  const discovery = typeof source === "string" && sources.has(source) ? source : null;
  await db.batch([
    db
      .prepare(
        `INSERT INTO account_credentials (account_id,salt,digest,rounds,discovery,changed_at)
      VALUES (?,?,?,?,?,?) ON CONFLICT (account_id) DO UPDATE SET
      salt=excluded.salt, digest=excluded.digest, rounds=excluded.rounds,
      changed_at=excluded.changed_at, failures=0, last_attempt=0`,
      )
      .bind(id, hash.salt, hash.digest, hash.rounds, discovery, now()),
    db.prepare("DELETE FROM sessions WHERE account_id=?").bind(id),
  ]);
}

export async function setPassword(db: D1Like, id: string, value: string, source: unknown) {
  await storePassword(db, id, await hashPassword(value), source);
}

export const hasPassword = async (db: D1Like, email: string) =>
  Boolean(
    await db
      .prepare(
        "SELECT 1 FROM accounts a JOIN account_credentials c ON c.account_id=a.id WHERE a.email=? AND a.verified_at IS NOT NULL",
      )
      .bind(email)
      .first(),
  );

export async function passwordAccount(db: D1Like, email: string, password: unknown) {
  if (!validPassword(password)) return null;
  const account = await db
    .prepare(
      `SELECT a.id,a.email,a.plan,a.created_at,c.salt,c.digest,c.rounds
    FROM accounts a JOIN account_credentials c ON c.account_id=a.id WHERE a.email=? AND a.verified_at IS NOT NULL`,
    )
    .bind(email)
    .first<{
      id: string;
      email: string;
      plan: string;
      created_at: number;
      salt: string;
      digest: string;
      rounds: number;
    }>();
  if (!account) return null;
  const t = now(),
    windowStart = t - 900000;
  const attempt = await db
    .prepare(
      `UPDATE account_credentials SET
      failures=CASE WHEN last_attempt<? THEN 1 ELSE failures+1 END,
      last_attempt=? WHERE account_id=? AND digest=? AND (last_attempt<? OR failures<8)`,
    )
    .bind(windowStart, t, account.id, account.digest, windowStart)
    .run();
  if (!attempt.meta?.changes) return null;
  if (!sameHex(account.digest, await derive(password, account.salt, account.rounds))) return null;
  const cleared = await db
    .prepare("UPDATE account_credentials SET failures=0 WHERE account_id=? AND digest=?")
    .bind(account.id, account.digest)
    .run();
  if (!cleared.meta?.changes) return null;
  await db.prepare("UPDATE accounts SET last_login_at=? WHERE id=?").bind(t, account.id).run();
  return { id: account.id, email: account.email, plan: account.plan, created_at: account.created_at };
}
