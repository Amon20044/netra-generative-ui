import { wikimediaEnterpriseSearch, wikimediaTokenProvider, wikipediaSearch, type WikimediaTokenStatus } from 'netra-engine/server';
import { cloudflareEnv, envString } from './server-env';

/**
 * The research agent's source. With Wikimedia Enterprise credentials (server secrets only), answers are grounded in Structured Contents
 * (abstract, infobox facts, how-it-works sections). On Workers the tokens live in one Durable Object (worker/token-vault.ts), so every
 * isolate shares one token and renewal happens once (login about every 90 days with WIKIMEDIA_USERNAME + WIKIMEDIA_PASSWORD, refresh daily).
 * Elsewhere (local dev, tests) a per-process provider does the same. Without credentials, the free Wikipedia search answers.
 */
/** Wikimedia User-Agent policy: name, version, contact. A generic agent gets 429 on almost every request from shared cloud IPs. */
export const RESEARCH_USER_AGENT = 'Netra/0.2 (https://netra.arisyn.studio; research agent) netra-engine/0.2';

let local: ReturnType<typeof wikimediaTokenProvider> | null = null;
let localKey = '';

async function credentials() {
  const [accessToken, refreshToken, username, password] = await Promise.all([
    envString('WIKIMEDIA_ENTERPRISE_TOKEN'), envString('WIKIMEDIA_REFRESH_TOKEN'), envString('WIKIMEDIA_USERNAME'), envString('WIKIMEDIA_PASSWORD'),
  ]);
  return { accessToken, refreshToken, username, password, any: Boolean(accessToken || refreshToken || password) };
}

async function vault() {
  const ns = (await cloudflareEnv())?.TOKEN_VAULT;
  return ns ? ns.get(ns.idFromName('wikimedia')) : null;
}

function localProvider(c: Awaited<ReturnType<typeof credentials>>) {
  const k = `${c.accessToken.slice(-12)}|${c.refreshToken.slice(-12)}|${c.username}|${c.password ? 1 : 0}`;
  if (!local || k !== localKey) { local = wikimediaTokenProvider(c); localKey = k; }
  return local;
}

export async function researchSearch() {
  const c = await credentials();
  // Wikimedia throttles agents that do not say who they are; this one names the site.
  if (!c.any) return wikipediaSearch({ deep: 2, userAgent: RESEARCH_USER_AGENT });
  const stub = await vault();
  if (!stub) return wikimediaEnterpriseSearch({ token: localProvider(c), depth: 2 });
  const token = Object.assign(() => stub.token().catch(() => null), { invalidate: (stale: string) => stub.invalidate(stale).catch(() => undefined) });
  return wikimediaEnterpriseSearch({ token, depth: 2 });
}

/** For /api/config: where research comes from and how it renews. Never contains a token, never triggers a renewal. */
export async function researchStatus(): Promise<WikimediaTokenStatus> {
  const c = await credentials();
  if (!c.any) return { source: 'wikipedia', expiresInSec: 0, renews: 'none', lastError: 'not-configured' };
  try {
    const stub = await vault();
    if (stub) return await stub.status();
    const p = localProvider(c);
    await p.ready();
    return p.status();
  } catch {
    return { source: 'wikipedia', expiresInSec: 0, renews: 'none', lastError: 'vault-unavailable' };
  }
}
