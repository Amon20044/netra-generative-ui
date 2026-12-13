/**
 * Pure sliding-window rate limiting. Storage-agnostic so the same logic runs in
 * the Durable Object (production), the in-memory fallback (dev/tests), and unit
 * tests. A "hit" is the timestamp of an allowed request.
 */
export interface Decision {
  allowed: boolean;
  limit: number;
  /** Requests still available in the current window after this decision. */
  remaining: number;
  /** Epoch ms when the oldest hit expires and a slot frees up. */
  resetAt: number;
  /** Seconds the caller should wait before trying again (0 when allowed). */
  retryAfterSec: number;
}

export interface Consumed {
  hits: number[];
  decision: Decision;
  /** Identifies this hit so it can be refunded; null when denied. */
  ticket: number | null;
}

export function consumeHit(hits: number[], now: number, limit: number, windowMs: number): Consumed {
  const live = hits.filter((t) => t > now - windowMs);
  if (live.length >= limit) {
    const resetAt = (live[0] ?? now) + windowMs;
    return {
      hits: live,
      ticket: null,
      decision: { allowed: false, limit, remaining: 0, resetAt, retryAfterSec: Math.max(1, Math.ceil((resetAt - now) / 1000)) },
    };
  }
  // Tickets must be unique even within one millisecond.
  let ticket = now;
  while (live.includes(ticket)) ticket += 0.001;
  const next = [...live, ticket];
  return {
    hits: next,
    ticket,
    decision: { allowed: true, limit, remaining: limit - next.length, resetAt: (next[0] ?? now) + windowMs, retryAfterSec: 0 },
  };
}

/** Give back one hit (the upstream failed before producing anything). */
export function refundHit(hits: number[], ticket: number): number[] {
  const index = hits.indexOf(ticket);
  return index === -1 ? hits : [...hits.slice(0, index), ...hits.slice(index + 1)];
}

export function peekHits(hits: number[], now: number, limit: number, windowMs: number): Decision {
  const live = hits.filter((t) => t > now - windowMs);
  const full = live.length >= limit;
  const resetAt = (live[0] ?? now) + windowMs;
  return {
    allowed: !full,
    limit,
    remaining: Math.max(0, limit - live.length),
    resetAt: live.length ? resetAt : now,
    retryAfterSec: full ? Math.max(1, Math.ceil((resetAt - now) / 1000)) : 0,
  };
}
