import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createDeepSeek } from '@ai-sdk/deepseek';
import { createGroq } from '@ai-sdk/groq';
import { withRetry, type RetryOptions } from './resilient-fetch';
import { tierOf } from './models';

export const DEFAULT_PROVIDER = 'opencode-go';
/** DeepSeek V4.1 Flash on OpenCode Go: fast, cheap, and strong at structured HTML. */
export const DEFAULT_MODEL = 'deepseek-v4.1-flash';
/** OpenCode Go's documented public endpoint (OpenAI-compatible Chat Completions). */
export const OPENCODE_GO_BASE_URL = 'https://opencode.ai/zen/go/v1';
export const OPENCODE_GO_GOOGLE_URL = 'https://opencode.ai/inference/go/google/v1beta';
export const USER_AGENT = 'netra-ui-builder/1.0';

/**
 * An "Other (OpenAI-compatible)" endpoint, checked before the server ever calls it: https only, no credentials in the URL, and no
 * loopback, private, link-local or internal hosts. Returns the normalised URL (no trailing slash) or throws a readable error.
 */
/** Providers whose endpoint the visitor types in: any OpenAI-compatible or Anthropic-compatible API. */
export function isCustomProvider(provider: string): boolean {
  return provider === 'custom' || provider === 'custom-anthropic';
}

export function safeBaseURL(raw: string): string {
  let url: URL;
  try { url = new URL(String(raw).trim()); } catch { throw new Error('Enter the endpoint as a full URL, like https://api.example.com/v1.'); }
  if (url.protocol !== 'https:') throw new Error('The endpoint must use https.');
  if (url.username || url.password) throw new Error('Put the key in the API key field, not in the URL.');
  if (url.search || url.hash) throw new Error('Use the base URL only (no ?query or #fragment).');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  const privateV4 = ipv4 && (() => {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  })();
  const privateV6 = host.includes(':') && (host === '::' || host === '::1' || /^(fc|fd|fe8|fe9|fea|feb)/.test(host) || host.startsWith('::ffff:'));
  if (host === 'localhost' || /\.(localhost|local|internal|lan|home|corp|intranet)$/.test(host) || !host.includes('.') && !host.includes(':') || privateV4 || privateV6) {
    throw new Error('That endpoint is not reachable from Netra (private or local address).');
  }
  return url.toString().replace(/\/+$/, '');
}

export interface ModelOptions {
  /** Override the OpenCode Go endpoint (tests, staging). */
  baseURL?: string;
  retry?: RetryOptions;
  /** Collects what every call costs (OpenCode reports the price of the exact model per call). */
  meter?: UsageMeter;
  /** Netra's shared key only: when the Go plan's allowance runs out, answer with the free models Go still serves. */
  fallback?: boolean;
}

/** What a turn cost, summed over every model call in it (intent judge, writer, 3D modeler, review rounds). */
export interface UsageMeter {
  /** US dollars at the provider's list price for the model used (OpenCode: usage.opencode.list_cost, else usage.cost). */
  usd: number;
  /** OpenCode Go plan allowance used (US dollars). */
  allowance: number;
  inputTokens: number;
  /** Input tokens read from the provider's prompt cache. */
  cachedTokens: number;
  /** The largest single prompt in the turn (how full the context window got). */
  contextTokens: number;
  outputTokens: number;
  calls: number;
  /** Set when a call was answered by a free fallback model because the Go plan's allowance ran out. */
  fallback?: { model: string; resetAt?: number };
}
export const newMeter = (): UsageMeter => ({ usd: 0, allowance: 0, inputTokens: 0, cachedTokens: 0, contextTokens: 0, outputTokens: 0, calls: 0 });

function addUsage(meter: UsageMeter, usage: unknown): void {
  if (!usage || typeof usage !== 'object') return;
  const u = usage as { prompt_tokens?: number; completion_tokens?: number; cost?: number; prompt_cache_hit_tokens?: number; prompt_tokens_details?: { cached_tokens?: number }; opencode?: { list_cost?: number; allowance?: number } };
  meter.calls++;
  const input = Number(u.prompt_tokens) || 0;
  meter.inputTokens += input;
  meter.contextTokens = Math.max(meter.contextTokens, input);
  meter.cachedTokens += Number(u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens) || 0;
  meter.outputTokens += Number(u.completion_tokens) || 0;
  meter.usd += Number(u.opencode?.list_cost ?? u.cost) || 0;
  meter.allowance += Number(u.opencode?.allowance) || 0;
}

/** Read the usage of a model response without consuming what the SDK reads (a streamed body is teed and scanned for its usage chunk). */
function meterResponse(res: Response, meter: UsageMeter): Response {
  if (!res.ok || !res.body) return res;
  const type = res.headers.get('content-type') ?? '';
  if (type.includes('application/json')) {
    res.clone().json().then((j: { usage?: unknown }) => addUsage(meter, j?.usage)).catch(() => {});
    return res;
  }
  if (!type.includes('event-stream')) return res;
  const [mine, theirs] = res.body.tee();
  (async () => {
    const reader = mine.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:') || !line.includes('"usage"')) continue;
        try { const j = JSON.parse(line.slice(5)); if (j?.usage) addUsage(meter, j.usage); } catch { /* not JSON */ }
      }
    }
  })().catch(() => {});
  return new Response(theirs, { status: res.status, statusText: res.statusText, headers: res.headers });
}

/**
 * Free models OpenCode Go still serves when the plan's 5-hour allowance is used up, best first. Probed on 2026-12-13 while the plan
 * was exhausted: each answered a short prompt at no cost (beam 1.5s, savant 1.7s, iceman 6s). muse-ember spent its whole budget
 * thinking and returned no text, and the Zen `-free` models refuse API clients, so neither is here.
 */
export const GO_FALLBACK_MODELS = ['beam-contributor', 'subq-savant-1.4-free', 'iceman-contributor-free'] as const;

/** Until when this isolate skips the paid plan (ms since epoch). Learned from the first refusal, so later calls go straight to a free model. */
let goRestingUntil = 0;
let goResetAt: number | undefined;

/** "OpenCode Go usage limit reached (5-hour, resets in 24m)" → the reset time, or undefined when the text is not a plan refusal. */
export function goLimitReset(text: string, now = Date.now()): number | undefined {
  if (!/GoUsageLimitError|usage limit reached/i.test(text)) return undefined;
  const m = /resets? in ((?:\d+\s*[dhms]\s*)+)/i.exec(text);
  let sec = 0;
  if (m) for (const [, n, u] of m[1].matchAll(/(\d+)\s*([dhms])/gi)) sec += Number(n) * ({ d: 86400, h: 3600, m: 60, s: 1 } as Record<string, number>)[u.toLowerCase()];
  return now + (sec || 600) * 1000;
}

/** The reply when the plan and every free fallback are out. The message is matched by the chat UI ("out of fuel"). */
function outOfFuel(resetAt: number): Response {
  const minutes = Math.max(1, Math.ceil((resetAt - Date.now()) / 60_000));
  const wait = minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
  return new Response(JSON.stringify({ error: { type: 'NetraOutOfFuel', message: `Netra is out of fuel: the shared plan and the free models are used up (resets in ${wait}).` } }), {
    status: 429,
    // Long Retry-After: the retry layer fails fast instead of waiting here.
    headers: { 'content-type': 'application/json', 'retry-after': String(Math.ceil((resetAt - Date.now()) / 1000)) },
  });
}

/**
 * Wraps the raw fetch under the retry layer. A Go plan refusal (429 GoUsageLimitError) is answered by the next free model at once,
 * with the same request body (DeepSeek's `reasoning_effort: "none"` is dropped; other models may reject it). Once refused, this isolate
 * goes straight to the free models until the reset time. Only Chat Completions on the Go endpoint are rerouted.
 */
function withGoFallback(base: typeof fetch, meter?: UsageMeter): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const raw = typeof init?.body === 'string' ? init.body : null;
    if (!raw || !url.startsWith(OPENCODE_GO_BASE_URL) || !url.endsWith('/chat/completions')) return base(input, init);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return base(input, init); }
    if (typeof body.model !== 'string' || (GO_FALLBACK_MODELS as readonly string[]).includes(body.model)) return base(input, init);
    if (Date.now() >= goRestingUntil) {
      const res = await base(input, init);
      if (res.status !== 429) return res;
      const resetAt = goLimitReset(await res.clone().text().catch(() => ''));
      if (!resetAt) return res;
      await res.body?.cancel().catch(() => undefined);
      goRestingUntil = resetAt;
      goResetAt = resetAt;
    }
    for (const model of GO_FALLBACK_MODELS) {
      if (init?.signal?.aborted) break;
      const next: Record<string, unknown> = { ...body, model };
      delete next.reasoning_effort;
      const res = await base(input, { ...init, body: JSON.stringify(next) }).catch(() => null);
      if (res?.ok) {
        if (meter) meter.fallback = { model, resetAt: goResetAt };
        return res;
      }
      await res?.body?.cancel().catch(() => undefined);
    }
    return outOfFuel(goResetAt ?? Date.now() + 600_000);
  };
}

/**
 * Every provider call goes through one resilient transport: transient failures
 * (network, 408/409/425/429/5xx) are retried with jittered backoff and
 * Retry-After, and OpenCode gets its required client identity header. The AI SDK
 * is told `maxRetries: 0` at call sites so retries are not multiplied.
 */
function transport(options: ModelOptions, identify = false): typeof fetch {
  const retrying = withRetry(options.fallback ? { ...options.retry, fetch: withGoFallback(options.retry?.fetch ?? ((i, o) => globalThis.fetch(i, o)), options.meter) } : options.retry);
  const metered = (p: Promise<Response>) => (options.meter ? p.then((r) => meterResponse(r, options.meter!)) : p);
  return (url, init) => {
    if (!identify) return metered(retrying(url, init));
    // The AI SDK replaces provider user-agent headers when it dispatches.
    // OpenCode asks each client to identify itself at the transport layer.
    const headers = new Headers(init?.headers);
    headers.set('user-agent', USER_AGENT);
    return metered(retrying(url, { ...init, headers }));
  };
}

/**
 * DeepSeek on OpenCode Go "thinks" before it writes, which costs 10+ seconds of
 * silence on a UI generation (measured). Turning that off makes HTML start
 * streaming immediately. Other providers/models are left on their defaults.
 */
export function providerOptionsFor(provider: string, modelId: string, effort?: 'low' | 'medium' | 'high') {
  // A chosen thinking level applies to any OpenAI-compatible model; without one, DeepSeek answers straight away (its fastest mode).
  if (effort && provider !== 'anthropic' && provider !== 'google') return { openai: { reasoningEffort: effort } };
  return provider === 'opencode-go' && tierOf(modelId) && /^deepseek/i.test(modelId) ? { openai: { reasoningEffort: 'none' as const } } : undefined;
}

/** Compatible gateways can serve fixed-sampling models under arbitrary IDs. Let those deployments choose their own defaults. */
export function modelCallSettings(provider: string, modelId: string, temperature?: number, effort?: 'low' | 'medium' | 'high') {
  const gatewayDefaults = isCustomProvider(provider) || provider === 'openrouter' || (provider === 'opencode-go' && !tierOf(modelId));
  return { providerOptions: providerOptionsFor(provider, modelId, effort), temperature: gatewayDefaults || effort ? undefined : temperature };
}

export function languageModel(provider: string, apiKey: string, modelId: string, sessionId: string, options: ModelOptions = {}) {
  if (!apiKey.trim()) throw new Error('Add your model API key in Connections.');
  // These gateways receive the identifier as a JSON value; aliases can contain spaces or version markers such as @.
  const modelPattern = isCustomProvider(provider) || provider === 'openrouter' ? /^[ -~]{1,150}$/ : /^[\w./:-]{1,150}$/;
  if (!modelPattern.test(modelId) || modelId.trim() !== modelId) throw new Error('Enter a valid model ID.');
  const fetch = transport(options);
  switch (provider) {
    case 'opencode-go': {
      const headers = { Authorization: `Bearer ${apiKey}`, 'user-agent': USER_AGENT, 'x-opencode-session': sessionId };
      const identified = transport(options, true);
      // Gemini models keep OpenCode's native Gemini API; everything else (DeepSeek, …) is Chat Completions.
      if (/^gemini/i.test(modelId)) {
        return createGoogleGenerativeAI({ apiKey, baseURL: OPENCODE_GO_GOOGLE_URL, headers, fetch: identified })(modelId);
      }
      return createOpenAI({ apiKey, baseURL: options.baseURL ?? OPENCODE_GO_BASE_URL, headers, fetch: identified }).chat(modelId);
    }
    case 'google': return createGoogleGenerativeAI({ apiKey, fetch })(modelId);
    case 'anthropic': return createAnthropic({ apiKey, fetch })(modelId);
    case 'openai': return createOpenAI({ apiKey, fetch }).chat(modelId);
    case 'deepseek': return createDeepSeek({ apiKey, fetch })(modelId);
    case 'groq': return createGroq({ apiKey, fetch })(modelId);
    case 'custom': {
      if (!options.baseURL) throw new Error('Add the endpoint URL for your OpenAI-compatible provider in Connections.');
      return createOpenAI({ apiKey, baseURL: safeBaseURL(options.baseURL), fetch }).chat(modelId);
    }
    case 'custom-anthropic': {
      if (!options.baseURL) throw new Error('Add the endpoint URL for your Anthropic-compatible provider in Connections.');
      return createAnthropic({ apiKey, baseURL: safeBaseURL(options.baseURL), fetch })(modelId);
    }
    case 'openrouter': return createOpenAI({ apiKey, baseURL: 'https://openrouter.ai/api/v1', fetch }).chat(modelId);
    default: throw new Error('Unsupported model provider.');
  }
}
