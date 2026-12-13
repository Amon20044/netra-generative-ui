import { readReasoning } from './reasoning';
import type { ProviderConfig } from './sessions';
import { modelLabelFor, type ModelInfo, type ModelTier } from './models';
import { deviceId } from './cloud-sync';

/** What `/api/config` says a keyless visitor gets. */
export interface SharedInfo {
  enabled: boolean;
  provider: string;
  /** Local development bridge name ("Claude" or "Codex") when provider is local-codex. */
  bridge?: string;
  model: string;
  limit: number;
  windowSec: number;
  remaining: number;
  resetAt: number | null;
  /** The request carried a valid owner unlock token: no allowance applies. */
  unlimited?: boolean;
  /** Allowance per tier (Go models, OpenCode free models). */
  tiers?: Record<ModelTier, { limit: number; windowSec: number; remaining: number; resetAt: number | null }>;
  /** The visitor may pick the shared model (local development or the owner's unlock token). The hosted site always uses `model`. */
  choice?: boolean;
  /** The picker's catalogue, sent only when `choice` is true. */
  models?: Record<ModelTier, ModelInfo[]>;
}

const SHARED_PROVIDER = 'opencode-go';

/** Display names for models we ship or recommend; unknown ids render as-is. */
const MODEL_NAMES: Record<string, string> = {
  'deepseek-v4.1-flash': 'DeepSeek V4.1 Flash',
  'deepseek-v4-pro': 'DeepSeek V4 Pro',
  'gemini-4-argon': 'Gemini 4 Argon',
};
export function modelName(id: string): string { return MODEL_NAMES[id] ?? modelLabelFor(id); }

export function hasOwnKey(config: ProviderConfig | null): boolean { return Boolean(config?.apiKey?.trim()); }

/** True when the visitor will use the shared free model (no key of their own). */
export function usesSharedModel(config: ProviderConfig | null, shared: SharedInfo | null): boolean {
  if (shared?.provider === 'local-codex') return shared.enabled;
  return !hasOwnKey(config) && Boolean(shared?.enabled) && (config?.provider ?? SHARED_PROVIDER) === SHARED_PROVIDER;
}

/** A visitor can generate with their own key, or with the shared model when it is on. First-time visitors need nothing. */
export function canGenerate(config: ProviderConfig | null, shared: SharedInfo | null): boolean {
  return hasOwnKey(config) || usesSharedModel(config, shared);
}

/** Headers for `/api/chat`. Without a key, only the session id (and unlock token, if any) are sent so the server applies the shared default. */
export function requestHeaders(config: ProviderConfig | null, sessionId: string, unlockToken = '', sharedModel = ''): Record<string, string> {
  const effort = readReasoning();
  const base: Record<string, string> = {
    // A fixed thinking level from the model picker. Auto sends nothing: each model call then thinks as hard as its plan needs.
    ...(effort !== 'auto' ? { 'X-Reasoning-Effort': effort } : {}),
    // The shared-model pick (Go or free). Ignored by the server when the visitor brings their own key.
    ...(sharedModel ? { 'X-Shared-Model': sharedModel } : {}),
    ...(sessionId ? { 'X-Session-Id': sessionId } : {}),
    // This browser's cloud identity (owns its saved chats until the visitor signs in; canvases then travel by pointer).
    ...(deviceId() ? { 'X-Device-Id': deviceId() } : {}),
    // Always sent when present: the server validates it, and it is how the owner skips the free-tier limit.
    ...(unlockToken ? { 'X-Unlimited-Token': unlockToken } : {}),
  };
  if (!config) return base;
  if (!hasOwnKey(config)) return config.provider === SHARED_PROVIDER ? base : { ...base, 'X-Provider': config.provider };
  return { ...base, 'X-Provider': config.provider, 'X-Api-Key': config.apiKey.trim(), 'X-Model-Id': config.modelId, ...((config.provider === 'custom' || config.provider === 'custom-anthropic') && config.baseURL ? { 'X-Base-Url': config.baseURL.trim() } : {}) };
}

export function modelLabel(config: ProviderConfig | null, shared: SharedInfo | null, sharedModel = ''): string {
  if (shared?.provider === 'local-codex') return (shared.bridge ?? 'Codex') + ' · ' + shared.model;
  if (hasOwnKey(config)) return modelName(config!.modelId);
  if (usesSharedModel(config, shared)) return `${shared!.unlimited ? 'Unlimited' : 'Free'} · ${modelName(sharedModel || shared!.model)}`;
  return 'Connect model';
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export interface FriendlyError {
  title: string;
  message: string;
  /** Seconds until retrying can work (rate limits). */
  retryAfterSec?: number;
  /** A retry of the same request is worth offering. */
  canRetry: boolean;
  /** The fix is to add/replace an API key. */
  needsKey: boolean;
  /** "fuel": Netra's shared plan and its free fallback models are all used up (shown as its own card). */
  kind?: 'fuel';
}

interface ErrorLike { message?: string; status?: number; serverCode?: string; retryAfterSec?: number; retryable?: boolean }

/** Turn any failure into something a first-time user can act on. Never exposes raw provider payloads. */
export function friendlyError(error: unknown, options: { usingSharedModel?: boolean } = {}): FriendlyError | null {
  if (!error) return null;
  const e = (typeof error === 'object' ? error : { message: String(error) }) as ErrorLike;
  const text = String(e.message ?? '');
  if (/out of fuel|NetraOutOfFuel/i.test(text)) {
    return { kind: 'fuel', title: 'Netra ran out of fuel', message: 'The shared plan and the free models are used up for now.', retryAfterSec: resetSeconds(text) ?? e.retryAfterSec, canRetry: true, needsKey: true };
  }
  if (e.serverCode === 'rate_limited' || e.status === 429 && options.usingSharedModel) {
    return { title: 'Free limit reached', message: text || 'You have used your free generations for now.', retryAfterSec: e.retryAfterSec, canRetry: true, needsKey: true };
  }
  if (e.serverCode === 'key_required' || e.status === 401) {
    return { title: 'Add an API key', message: text || 'Add your model API key in Connections to continue.', canRetry: false, needsKey: true };
  }
  if (e.status === 413 || e.serverCode === 'too_long') {
    return { title: 'Too much to process', message: text || 'Shorten the request or start a new chat.', canRetry: false, needsKey: false };
  }
  if (/\b(401|403)\b|unauthori[sz]ed|invalid.{0,20}(api )?(key|credential|token)|incorrect api key|permission/i.test(text)) {
    return { title: 'Your API key was rejected', message: 'The provider did not accept this key. Check it in Connections, or clear it to use the free model.', canRetry: false, needsKey: true };
  }
  if (/free usage limit|FreeUsageLimit/i.test(text)) {
    return { title: 'That free model is full right now', message: 'OpenCode\'s free models share limited capacity and this one is used up. Pick a Go model (default: DeepSeek V4.1 Flash) or try another free model.', canRetry: false, needsKey: false };
  }
  if (/usage limit reached|allowance (is )?used up/i.test(text)) {
    const reset = resetSeconds(text);
    const when = reset ? `It resets in ${formatWait(reset)}.` : 'It resets on its own shortly.';
    // Netra's shared key falls back to free models on its own, so this mostly reaches people whose own plan ran out.
    return options.usingSharedModel
      ? { title: 'The model allowance is used up', message: `${when} Try again then, or add your own key in Connections to keep going now.`, retryAfterSec: reset ?? e.retryAfterSec, canRetry: true, needsKey: true }
      : { title: 'Your plan is used up for now', message: `Your provider's allowance ran out. ${when} Try again then, or switch to another key in Connections.`, retryAfterSec: reset ?? e.retryAfterSec, canRetry: true, needsKey: true };
  }
  if (/\b429\b|rate.?limit|quota|insufficient|exceeded/i.test(text)) {
    return { title: 'The model is at capacity', message: 'The provider is rate limiting requests right now. Wait a moment and try again.', retryAfterSec: e.retryAfterSec, canRetry: true, needsKey: false };
  }
  if (/did not respond, so we stopped waiting|no_response/i.test(text)) {
    return { title: 'Netra did not respond', message: 'The server did not start answering within 90 seconds. Try again in a moment.', canRetry: true, needsKey: false };
  }
  if (/took too long, so it was stopped/i.test(text)) {
    return { title: 'This one took too long', message: 'We stop answers that run past ten minutes so nothing hangs. Anything that arrived is kept. Try again, or ask for a smaller piece first.', canRetry: true, needsKey: false };
  }
  if (/stopped making progress|stopped waiting/i.test(text)) {
    return { title: 'The answer got stuck', message: 'Nothing new arrived for a few minutes, so we stopped it. Anything that arrived is kept. Try again.', canRetry: true, needsKey: false };
  }
  if (/stopped writing|did not start answering|model_stalled/i.test(text)) {
    return { title: 'The model went quiet', message: 'It stopped sending the answer, so we ended the wait. Anything that arrived is kept. Try again, or pick a faster model.', canRetry: true, needsKey: false };
  }
  if ((e as { code?: string }).code === 'stream_interrupted' || /connection dropped|connection seems to have stalled|could not be resumed/i.test(text)) {
    return { title: 'Connection lost', message: 'The connection dropped before the answer finished. Your chat is saved. Try again to continue.', canRetry: true, needsKey: false };
  }
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(text)) {
    return { title: 'You seem to be offline', message: 'Check your connection, then try again.', canRetry: true, needsKey: false };
  }
  if (e.status !== undefined && e.status >= 500 || /\b50[0-4]\b|artifact generation failed|overloaded|unavailable|timed? ?out/i.test(text)) {
    return { title: 'The model is busy', message: 'We already retried automatically, but the provider did not recover. Try again in a moment.', canRetry: true, needsKey: false };
  }
  return { title: 'Something went wrong', message: 'The request did not complete. Try again; if it keeps happening, check Connections.', canRetry: true, needsKey: false };
}

/** "resets in 24m" / "resets in 1h 5m" / "resets in 2d" → seconds. */
function resetSeconds(text: string): number | undefined {
  const m = /resets? in ((?:\d+\s*[dhms]\s*)+)/i.exec(text);
  if (!m) return undefined;
  let s = 0;
  for (const [, n, u] of m[1].matchAll(/(\d+)\s*([dhms])/gi)) s += Number(n) * ({ d: 86400, h: 3600, m: 60, s: 1 } as Record<string, number>)[u.toLowerCase()];
  return s || undefined;
}

function formatWait(sec: number): string {
  if (sec < 90) return 'about a minute';
  if (sec < 3600) return `${Math.round(sec / 60)} minutes`;
  if (sec >= 86400) { const d = Math.floor(sec / 86400), hr = Math.round((sec % 86400) / 3600); return `${d} day${d > 1 ? 's' : ''}${hr ? ` ${hr} h` : ''}`; }
  const h = Math.floor(sec / 3600), min = Math.round((sec % 3600) / 60);
  return min ? `${h} h ${min} min` : `${h} h`;
}
