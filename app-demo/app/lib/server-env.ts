/**
 * Server configuration, read from Cloudflare bindings when running on Workers
 * (secrets, vars, Durable Objects) and from `process.env` everywhere else
 * (Node tests, `next dev`).
 */
export interface RuntimeEnv {
  [key: string]: unknown;
  RATE_LIMITER?: DurableObjectNamespaceLike;
  TOKEN_VAULT?: { idFromName(name: string): unknown; get(id: unknown): TokenVaultStub };
}

/** The Wikimedia token vault Durable Object (worker/token-vault.ts). */
export interface TokenVaultStub {
  token(): Promise<string | null>;
  invalidate(stale: string): Promise<void>;
  status(): Promise<import('netra-engine/server').WikimediaTokenStatus>;
}

/** The slice of a Durable Object namespace we use. */
export interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): RateLimiterStub;
}

export interface RateLimiterStub {
  consume(limit: number, windowMs: number): Promise<{ hits?: never; decision: import('./rate-limit-core').Decision; ticket: number | null }>;
  refund(ticket: number): Promise<void>;
  peek(limit: number, windowMs: number): Promise<import('./rate-limit-core').Decision>;
}

let cached: Promise<RuntimeEnv | null> | undefined;

/** Cloudflare `env`, or null outside Workers. Resolved once per isolate. */
export function cloudflareEnv(): Promise<RuntimeEnv | null> {
  cached ??= (async () => {
    try {
      // The ignore comments keep Next/Turbopack from trying to bundle a scheme only workerd provides.
      const mod = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ 'cloudflare:workers');
      return (mod as { env?: RuntimeEnv }).env ?? null;
    } catch {
      return null;
    }
  })();
  return cached;
}

export async function envString(name: string, fallback = ''): Promise<string> {
  const value = (await cloudflareEnv())?.[name] ?? process.env[name];
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

export async function envInt(name: string, fallback: number, min = 1, max = Number.MAX_SAFE_INTEGER): Promise<number> {
  const parsed = Number.parseInt(await envString(name), 10);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

/**
 * Keep work alive after the response (Workers `waitUntil`; Cloudflare allows about 30 s past the response or a disconnect).
 * Outside Workers the promise simply runs. Never rejects.
 */
export function backgroundTask(promise: Promise<unknown>): void {
  const settled = promise.catch(() => undefined);
  void (async () => {
    try {
      const mod = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ 'cloudflare:workers');
      const wait = (mod as { waitUntil?: (p: Promise<unknown>) => void }).waitUntil;
      if (typeof wait === 'function') wait(settled);
    } catch { /* not on Workers */ }
  })();
}
