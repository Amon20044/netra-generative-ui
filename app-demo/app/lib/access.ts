import { codexEnabled, codexModelId, localRequest } from './local-codex';
import { reasoningFromHeader } from './reasoning';
import { DEFAULT_MODEL, DEFAULT_PROVIDER, isCustomProvider } from './providers';
import { DEFAULT_SHARED_MODEL, findModel, providerFor, tierOf, type ModelTier } from './models';
import { clientKey, getLimiter, rateLimitConfig, rateLimitHeaders, sha256Hex, type Decision } from './rate-limit';
import { envString } from './server-env';
import { requestUnlimited } from './unlock';
import { accountFromRequest, consumeUsage, refundUsage } from './auth';
import { cloudBindings } from './cloud-db';
import { localGuestChat, loopbackRequest } from './local-chat';
export { loopbackRequest };

/**
 * Who pays for a request. New visitors need no setup: with no key of their own
 * they use Netra's shared OpenCode Go key, pinned to one model and rate limited
 * per client. Anyone who brings a key is never limited and may pick any model.
 * Only local development and the owner's unlock token may pick a different shared model.
 */
export interface Access {
  provider: string;
  apiKey: string;
  modelId: string;
  /** Hashed, header-safe conversation id for the provider. */
  sessionId: string;
  /** Only for the "custom" (OpenAI-compatible) provider: the endpoint the visitor gave. */
  baseURL?: string;
  shared: boolean;
  /** True for the owner's unlock token: no allowance applies. */
  unlimited?: boolean;
  /** A fixed thinking level the visitor picked. Absent = auto. */
  reasoning?: 'instant' | 'low' | 'medium' | 'high';
  /** Present only for shared access. */
  rate?: Decision;
  /** The signed-in account whose daily allowance pays for this request (shared key only). */
  account?: string;
  /** Hand back the shared-allowance slot (call when the upstream failed before producing output). Idempotent. */
  release(): Promise<void>;
}

export interface TierStatus { limit: number; windowSec: number }
export interface SharedStatus {
  enabled: boolean;
  provider: string;
  model: string;
  limit: number;
  windowSec: number;
  /** Allowance per tier: Go models and the OpenCode free models. */
  tiers: { go: TierStatus; free: TierStatus };
}

export async function sharedStatus(): Promise<SharedStatus> {
  const { limit, windowSec } = await rateLimitConfig('free');
  const zen = await rateLimitConfig('zen');
  return {
    enabled: Boolean(await envString('OPENCODE_API_KEY')),
    provider: DEFAULT_PROVIDER,
    model: await envString('DEFAULT_MODEL', DEFAULT_MODEL),
    limit,
    windowSec,
    tiers: { go: { limit, windowSec }, free: { limit: zen.limit, windowSec: zen.windowSec } },
  };
}

function errorResponse(status: number, error: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return Response.json({ error, ...extra }, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

/** Whether this keyless visitor may pick the shared model: local development, or the owner's unlock token. */
export async function sharedModelChoice(request: Request, unlimited?: boolean): Promise<boolean> {
  return loopbackRequest(request) || (unlimited ?? await requestUnlimited(request));
}

export function formatWait(seconds: number): string {
  if (seconds < 90) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  return `${Math.ceil(seconds / 60)} minutes`;
}

// Generation and its stop/replay controls must agree on guest access.
function requiresAccount(request: Request, hasDatabase: boolean): boolean {
  if (codexEnabled()) return false;
  if (process.env.NODE_ENV === 'development') return !localGuestChat(request);
  return hasDatabase || process.env.NODE_ENV === 'production';
}

/** Who a request belongs to, without spending an allowance slot: the same session id `resolveAccess` derives. Owns run replays and commands. */
export async function sessionOwner(request: Request): Promise<string | undefined> {
  const raw = request.headers.get('X-Session-Id');
  if(!raw)return undefined;
  const account=await accountFromRequest(request);
  if (!account && requiresAccount(request, Boolean((await cloudBindings()).db))) return undefined;
  return (await sha256Hex(account ? account.id+":"+raw : raw)).slice(0,32);
}

export interface AccessOptions {
  review?: boolean;
  /** Which daily account allowance pays (signed-in accounts on the shared key). Default "generate". */
  usage?: 'generate' | 'studio';
}

export async function resolveAccess(request: Request, options: AccessOptions = {}): Promise<Access | Response> {
  const access = await resolveAccessInner(request, options);
  if (access instanceof Response) return access;
  const reasoning = reasoningFromHeader(request.headers.get('X-Reasoning-Effort'));
  return reasoning ? Object.assign(access, { reasoning }) : access;
}

async function resolveAccessInner(request: Request, options: AccessOptions = {}): Promise<Access | Response> {
  const headerKey = (request.headers.get('X-Api-Key') || '').trim();
  const headerProvider = request.headers.get('X-Provider') || DEFAULT_PROVIDER;
  const rawSession = request.headers.get('X-Session-Id') || crypto.randomUUID();
  const { db } = await cloudBindings();
  const identity=db ? await accountFromRequest(request) : null;
  if (identity || requiresAccount(request, Boolean(db))) {
    const expected = request.headers.get('X-Netra-Account');
    if (!identity || (expected && expected !== identity.id)) return errorResponse(401, 'Sign in to open your workspace.');
    if (identity.via !== 'session' && !identity.scopes.includes('generate')) return errorResponse(403, 'Generation access is required.');
  }
  const sessionId = (await sha256Hex(identity?identity.id+":"+rawSession:rawSession)).slice(0, 32);

  if (codexEnabled()) {
    if (!localRequest(request) || options.review) return errorResponse(403, 'Local Codex requires the local chat page.');
    return { provider: 'local-codex', apiKey: '', modelId: codexModelId(), sessionId, shared: false, release: async () => {} };
  }

  if (headerKey) {
    const baseURL = isCustomProvider(headerProvider) ? (request.headers.get('X-Base-Url') || '').trim().slice(0, 300) || undefined : undefined;
    return { provider: headerProvider, apiKey: headerKey, modelId: request.headers.get('X-Model-Id') || DEFAULT_MODEL, sessionId, shared: false, baseURL, release: async () => {} };
  }

  const shared = await sharedStatus();
  if (headerProvider !== DEFAULT_PROVIDER || !shared.enabled) {
    return errorResponse(401, 'Add your model API key in Connections to continue.', { code: 'key_required' });
  }

  // Which shared model, and which tier it belongs to. On the hosted site a visitor's pick is ignored: every keyless answer uses the
  // default model. Unknown ids fall back to the default (a visitor cannot name an arbitrary model on the shared key).
  const unlimited = await requestUnlimited(request);
  const asked = await sharedModelChoice(request, unlimited) ? (request.headers.get('X-Shared-Model') || '').trim() : '';
  const askedTier = asked ? tierOf(asked) : null;
  const tier: ModelTier = askedTier ?? 'go';
  const modelId = askedTier ? asked : shared.model;
  const provider = askedTier ? providerFor(modelId) : DEFAULT_PROVIDER;

  // The owner's unlock token: shared key, no allowance, and any OpenCode Go model for testing.
  if (unlimited) {
    const model = request.headers.get('X-Model-Id');
    return {
      provider: askedTier ? provider : DEFAULT_PROVIDER,
      apiKey: await envString('OPENCODE_API_KEY'),
      modelId: askedTier ? modelId : model && headerProvider === DEFAULT_PROVIDER ? model : shared.model,
      sessionId,
      shared: true,
      unlimited: true,
      release: async () => {},
    };
  }

  // A signed-in account (session cookie, connector key or OAuth token) uses its own daily allowance instead of the per-network window.
  const account = options.review ? null : identity;
  if (account && db && (account.via === 'session' || account.scopes.includes('generate'))) {
    const kind = options.usage ?? 'generate';
    const quota = await consumeUsage(db, account.id, kind);
    const resetAt = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`) + 86_400_000;
    const decision: Decision = { allowed: quota.allowed, limit: quota.limit, remaining: Math.max(0, quota.limit - quota.used), resetAt, retryAfterSec: quota.allowed ? 0 : Math.ceil((resetAt - Date.now()) / 1000) };
    if (!quota.allowed) {
      return errorResponse(429, `You have used today's ${quota.limit} ${kind === 'studio' ? 'Studio edits' : 'generations'} on your account. They reset at 00:00 UTC, or add your own API key in Connections for unlimited use.`, { code: 'daily_limit', retryAfter: decision.retryAfterSec, resetAt, limit: quota.limit }, rateLimitHeaders(decision));
    }
    let refunded = false;
    return {
      provider,
      apiKey: await envString('OPENCODE_API_KEY'),
      modelId: findModel(tier, modelId) ? modelId : DEFAULT_SHARED_MODEL,
      sessionId,
      shared: true,
      rate: decision,
      account: account.id,
      release: async () => {
        if (refunded) return;
        refunded = true;
        await refundUsage(db, account.id, kind).catch(() => undefined);
      },
    };
  }

  const scope = options.review ? 'review' : tier === 'free' ? 'zen' : 'free';
  const limiter = await getLimiter(scope);
  const key = await clientKey(request, scope);
  const { decision, ticket } = await limiter.consume(key);
  if (!decision.allowed) {
    return errorResponse(
      429,
      `You have used the ${decision.limit} ${tier === 'free' ? 'free-model' : 'free'} generations for now. Try again in ${formatWait(decision.retryAfterSec)}, or add your own API key in Connections for unlimited use.`,
      { code: 'rate_limited', retryAfter: decision.retryAfterSec, resetAt: decision.resetAt, limit: decision.limit },
      rateLimitHeaders(decision),
    );
  }
  let released = false;
  return {
    provider,
    apiKey: await envString('OPENCODE_API_KEY'),
    // Only catalogued models: a visitor cannot spend the shared key on an arbitrary one.
    modelId: findModel(tier, modelId) ? modelId : DEFAULT_SHARED_MODEL,
    sessionId,
    shared: true,
    rate: decision,
    release: async () => {
      if (released || ticket === null) return;
      released = true;
      await limiter.refund(key, ticket).catch(() => undefined);
    },
  };
}

export { rateLimitHeaders };
