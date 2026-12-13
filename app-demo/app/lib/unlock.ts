import { envString } from './server-env';

/**
 * Unlimited access for the owner. The password lives only as the Worker secret
 * UNLIMITED_PASSWORD. A correct password is exchanged for a signed, expiring
 * token; the browser keeps the token, never the password. Tokens are HMACs keyed
 * by the password, so changing the secret revokes every token at once.
 */
const TOKEN_VERSION = 'v1';
export const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const encoder = new TextEncoder();

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compares without exiting early on the first differing character. */
export function constantTimeEqual(a: string, b: string): boolean {
  const x = encoder.encode(a), y = encoder.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export async function unlockEnabled(): Promise<boolean> {
  return Boolean(await envString('UNLIMITED_PASSWORD'));
}

/** Hash both sides first so the comparison length never reveals the password's length. */
export async function passwordMatches(input: string, secret: string): Promise<boolean> {
  if (!secret || typeof input !== 'string' || input.length > 200) return false;
  const [a, b] = await Promise.all([hmacHex('netra-pw-check', input), hmacHex('netra-pw-check', secret)]);
  return constantTimeEqual(a, b);
}

export async function issueToken(secret: string, now = Date.now()): Promise<{ token: string; expiresAt: number }> {
  const expiresAt = now + TOKEN_TTL_MS;
  const signature = await hmacHex(secret, `netra-unlimited.${TOKEN_VERSION}.${expiresAt}`);
  return { token: `${TOKEN_VERSION}.${expiresAt}.${signature}`, expiresAt };
}

export async function tokenValid(token: string | null | undefined, secret: string, now = Date.now()): Promise<boolean> {
  if (!token || !secret || token.length > 200) return false;
  const [version, expires, signature, ...rest] = token.split('.');
  const expiresAt = Number(expires);
  if (version !== TOKEN_VERSION || rest.length || !signature || !Number.isFinite(expiresAt) || expiresAt <= now) return false;
  return constantTimeEqual(signature, await hmacHex(secret, `netra-unlimited.${TOKEN_VERSION}.${expiresAt}`));
}

/** True when the request carries a valid unlimited-access token. */
export async function requestUnlimited(request: Request): Promise<boolean> {
  const secret = await envString('UNLIMITED_PASSWORD');
  return secret ? tokenValid(request.headers.get('X-Unlimited-Token'), secret) : false;
}
