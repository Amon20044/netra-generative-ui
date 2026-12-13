import { consumeHit, peekHits, refundHit, type Decision } from './rate-limit-core';
import { cloudflareEnv, envInt } from './server-env';

export type { Decision } from './rate-limit-core';

export interface Limiter {
  consume(key: string): Promise<{ decision: Decision; ticket: number | null }>;
  refund(key: string, ticket: number): Promise<void>;
  peek(key: string): Promise<Decision>;
}

/** Per-isolate limiter. Correct on one instance; used in dev, tests, and as a fallback. */
export class MemoryLimiter implements Limiter {
  private readonly hits = new Map<string, number[]>();
  constructor(private readonly limit: number, private readonly windowMs: number, private readonly now: () => number = Date.now) {}

  async consume(key: string) {
    const now = this.now();
    this.sweep(now);
    const result = consumeHit(this.hits.get(key) ?? [], now, this.limit, this.windowMs);
    if (result.hits.length) this.hits.set(key, result.hits);
    return { decision: result.decision, ticket: result.ticket };
  }
  async refund(key: string, ticket: number) {
    const next = refundHit(this.hits.get(key) ?? [], ticket);
    if (next.length) this.hits.set(key, next); else this.hits.delete(key);
  }
  async peek(key: string) { return peekHits(this.hits.get(key) ?? [], this.now(), this.limit, this.windowMs); }

  /** Bound memory: drop expired buckets, and refuse to grow without limit. */
  private sweep(now: number) {
    if (this.hits.size < 512) return;
    for (const [key, list] of this.hits) if (!list.some((t) => t > now - this.windowMs)) this.hits.delete(key);
    while (this.hits.size > 10_000) this.hits.delete(this.hits.keys().next().value as string);
  }
}

/** Atomic, globally consistent limiter backed by one Durable Object per client. */
class DurableLimiter implements Limiter {
  /** Used only while the Durable Object cannot answer (its plan quota is used up, or it is down): per-instance counting, so the model keeps working and is still limited. */
  private readonly backup: MemoryLimiter;
  constructor(private readonly ns: NonNullable<Awaited<ReturnType<typeof cloudflareEnv>>>['RATE_LIMITER'] & object, private readonly limit: number, private readonly windowMs: number) {
    this.backup = new MemoryLimiter(limit, windowMs);
  }
  private stub(key: string) { return this.ns.get(this.ns.idFromName(key)); }
  async consume(key: string) {
    try { return await this.stub(key).consume(this.limit, this.windowMs); } catch { return this.backup.consume(key); }
  }
  async refund(key: string, ticket: number) {
    try { await this.stub(key).refund(ticket); } catch { await this.backup.refund(key, ticket); }
  }
  async peek(key: string) {
    try { return await this.stub(key).peek(this.limit, this.windowMs); } catch { return this.backup.peek(key); }
  }
}

const memory = new Map<string, MemoryLimiter>();

export interface RateLimitConfig { limit: number; windowSec: number }
/** `free`: the shared free tier. `unlock`: guesses at the unlimited-access password. */
export type LimitScope = 'free' | 'zen' | 'unlock' | 'review' | 'auth';

/**
 * Free tier: 5 requests per 5 minutes per client (RATE_LIMIT_MAX / RATE_LIMIT_WINDOW_SEC).
 * Unlock attempts: 5 per 15 minutes per client, so the password cannot be guessed.
 */
export async function rateLimitConfig(scope: LimitScope = 'free'): Promise<RateLimitConfig> {
  if (scope === 'free') return { limit: await envInt('RATE_LIMIT_MAX', 5, 1, 1000), windowSec: await envInt('RATE_LIMIT_WINDOW_SEC', 300, 10, 86_400) };
  // `zen`: the OpenCode free models. A larger allowance (they are free upstream), separate from the Go allowance.
  if (scope === 'zen') return { limit: await envInt('RATE_LIMIT_FREE_MAX', 10, 1, 1000), windowSec: await envInt('RATE_LIMIT_WINDOW_SEC', 300, 10, 86_400) };
  // `review`: the visual self-check loop (up to 3 repair calls per visual). Generous but bounded, so it cannot be used as a free model proxy.
  if (scope === 'review') return { limit: await envInt('RATE_LIMIT_REVIEW_MAX', 90, 1, 2000), windowSec: await envInt('RATE_LIMIT_WINDOW_SEC', 300, 10, 86_400) };
  // `auth`: sign-in code requests and checks per client (each address also has its own limits in app/lib/auth.ts).
  if (scope === 'auth') return { limit: await envInt('RATE_LIMIT_AUTH_MAX', 20, 1, 1000), windowSec: 900 };
  return { limit: 5, windowSec: 900 };
}

export async function getLimiter(scope: LimitScope = 'free'): Promise<Limiter> {
  const { limit, windowSec } = await rateLimitConfig(scope);
  const windowMs = windowSec * 1000;
  const ns = (await cloudflareEnv())?.RATE_LIMITER;
  if (ns) return new DurableLimiter(ns, limit, windowMs);
  const id = `${scope}:${limit}:${windowMs}`;
  let limiter = memory.get(id);
  if (!limiter) memory.set(id, limiter = new MemoryLimiter(limit, windowMs));
  return limiter;
}

/**
 * Collapse IPv6 to its /64 (one household or host can mint 2^64 addresses) and
 * leave IPv4 and IPv4-mapped addresses alone.
 */
export function normalizeIp(ip: string): string {
  const value = ip.trim().toLowerCase();
  const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return mapped[1];
  if (!value.includes(':')) return value;
  const [head, tail = ''] = value.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = value.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

/** The client address. `CF-Connecting-IP` is set by Cloudflare and cannot be spoofed by the caller. */
export function clientIp(request: Request): string {
  const cf = request.headers.get('cf-connecting-ip');
  if (cf) return normalizeIp(cf);
  const forwarded = request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',')[0] || '';
  return forwarded.trim() ? normalizeIp(forwarded) : 'local';
}

/** Hashed so raw addresses never appear in Durable Object names or logs. */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function clientKey(request: Request, scope: LimitScope = 'free'): Promise<string> {
  return (await sha256Hex(`netra-rl:${scope}:${clientIp(request)}`)).slice(0, 32);
}

export function rateLimitHeaders(decision: Decision): Record<string, string> {
  return {
    'X-RateLimit-Limit': String(decision.limit),
    'X-RateLimit-Remaining': String(decision.remaining),
    'X-RateLimit-Reset': String(Math.ceil(decision.resetAt / 1000)),
    ...(decision.allowed ? {} : { 'Retry-After': String(decision.retryAfterSec) }),
  };
}
