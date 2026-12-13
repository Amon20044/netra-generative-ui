import { codexEnabled, codexModelId, localBridgeName } from '../../lib/local-codex';
import { sharedModelChoice, sharedStatus } from '../../lib/access';
import { clientKey, getLimiter } from '../../lib/rate-limit';
import { requestUnlimited } from '../../lib/unlock';
import { FREE_MODELS, GO_MODELS } from '../../lib/models';
import { researchStatus } from '../../lib/research';

export const dynamic = 'force-dynamic';

/**
 * What a first-time visitor can do with no setup: whether the free shared model
 * is on, which model it is, and how much of their allowance is left (or that they hold the unlimited token).
 */
export async function GET(request: Request) {
  if (codexEnabled()) {
    return Response.json({ shared: { enabled: true, provider: 'local-codex', bridge: localBridgeName(), model: codexModelId(), unlimited: true, limit: 0, windowSec: 0, remaining: 0, resetAt: null }, research: null }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const shared = await sharedStatus();
  const unlimited = await requestUnlimited(request);
  // The hosted site answers every keyless visitor with the default model and shows no picker; local development may pick.
  const choice = await sharedModelChoice(request, unlimited);
  const tiers = {
    go: { ...shared.tiers.go, remaining: shared.tiers.go.limit, resetAt: null as number | null },
    free: { ...shared.tiers.free, remaining: shared.tiers.free.limit, resetAt: null as number | null },
  };
  if (shared.enabled && !unlimited) {
    for (const [name, scope] of (choice ? [['go', 'free'], ['free', 'zen']] : [['go', 'free']]) as [keyof typeof tiers, 'free' | 'zen'][]) {
      try {
        const decision = await (await getLimiter(scope)).peek(await clientKey(request, scope));
        tiers[name].remaining = decision.remaining;
        tiers[name].resetAt = decision.remaining < decision.limit ? decision.resetAt : null;
      } catch { /* optimistic; the real check happens on send */ }
    }
  }
  // Research source and renewal health (no token values, never renews from here).
  const research = await researchStatus().catch(() => null);
  return Response.json(
    { shared: { ...shared, remaining: tiers.go.remaining, resetAt: tiers.go.resetAt, unlimited, choice, tiers, models: choice ? { go: GO_MODELS, free: FREE_MODELS } : { go: GO_MODELS, free: [] } }, research },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
