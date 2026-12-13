/**
 * Fetch wrapper that retries transient upstream failures before the response
 * body is consumed, so a streamed generation either starts cleanly or fails
 * fast with the provider's real status.
 *
 * - Retries network errors and 408/409/425/429/5xx.
 * - Honors `Retry-After` (seconds or HTTP date), capped, otherwise exponential
 *   backoff with full jitter.
 * - Never retries after the caller aborted, and sleeps are abortable.
 * - Only replays string / buffer bodies (what the AI SDK sends).
 */
export interface RetryOptions {
  /** Retries after the first attempt. Default 2 (three attempts total). */
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Longest `Retry-After` we are willing to wait. Default 8s. */
  maxRetryAfterMs?: number;
  fetch?: typeof fetch;
  sleep?: (ms: number, signal?: AbortSignal | null) => Promise<void>;
  random?: () => number;
  /** Called before each wait, for logging/metrics. */
  onRetry?: (info: { attempt: number; status?: number; delayMs: number }) => void;
}

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

export function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUS.has(status);
}

export function parseRetryAfterMs(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

export function backoffMs(attempt: number, base: number, max: number, random: () => number): number {
  // Full jitter keeps simultaneous clients from retrying in lockstep.
  return Math.floor(random() * Math.min(max, base * 2 ** attempt));
}

function defaultSleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(timer); reject(signal?.reason ?? new DOMException('Aborted', 'AbortError')); };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function withRetry(options: RetryOptions = {}): typeof fetch {
  const { retries = 2, baseDelayMs = 400, maxDelayMs = 4000, maxRetryAfterMs = 8000, sleep = defaultSleep, random = Math.random, onRetry } = options;
  const run: typeof fetch = async (input, init) => {
    const impl = options.fetch ?? globalThis.fetch;
    const replayable = init?.body == null || typeof init.body === 'string' || init.body instanceof ArrayBuffer || ArrayBuffer.isView(init.body);
    const attempts = replayable ? retries : 0;
    for (let attempt = 0; ; attempt++) {
      let response: Response | undefined;
      let failure: unknown;
      try {
        response = await impl(input, init);
      } catch (error) {
        if (init?.signal?.aborted) throw error;
        failure = error;
      }
      const retryable = failure !== undefined || (response !== undefined && isRetryableStatus(response.status));
      if (!retryable || attempt >= attempts) {
        if (response) return response;
        throw failure;
      }
      const hinted = parseRetryAfterMs(response?.headers.get('retry-after') ?? null);
      // A very long Retry-After means "try later", not "wait here": fail fast with the real status.
      if (hinted !== null && hinted > maxRetryAfterMs) {
        if (response) return response;
        throw failure;
      }
      const delayMs = hinted ?? backoffMs(attempt, baseDelayMs, maxDelayMs, random);
      await response?.body?.cancel().catch(() => undefined);
      onRetry?.({ attempt: attempt + 1, status: response?.status, delayMs });
      await sleep(delayMs, init?.signal);
    }
  };
  return run;
}
