import type { SearchFn, SearchResult } from "./types.js";
import { wikipediaSearch } from "./wikipedia.js";
import { keywordsOf } from "./query.js";

export interface WikimediaEnterpriseOptions {
  /** A Wikimedia Enterprise access token, or a function that returns a fresh one (they last 24 hours; see `wikimediaTokenProvider`). */
  token?: string | ((() => Promise<string | null | undefined>) & { invalidate?: (stale: string) => unknown });
  /** Wikipedia language. Default "en". */
  lang?: string;
  /** Articles to read in depth per query (each is one Enterprise call). Default 2. */
  depth?: number;
  /** Characters of grounded content per article. Default 3,500. */
  maxChars?: number;
  fetch?: typeof fetch;
}

type Part = { type?: string; name?: string; value?: string; values?: string[]; has_parts?: Part[] };
interface Structured { name?: string; url?: string; abstract?: string; description?: string; infoboxes?: Part[]; sections?: Part[]; license?: Array<{ name?: string }> }

/** The infobox as "name: value" facts (dimensions, stages, dates, counts): exactly what a builder needs for proportions and timing. */
export function infoboxFacts(parts: Part[] | undefined, max = 40): string[] {
  const out: string[] = [];
  const walk = (list: Part[] | undefined, depth: number) => {
    for (const p of list ?? []) {
      if (out.length >= max || depth > 6) return;
      const v = typeof p.value === "string" && p.value.trim() ? p.value.trim() : Array.isArray(p.values) && p.values.length ? p.values.slice(0, 4).join(", ") : "";
      if (p.name && v) out.push(`${p.name.trim()}: ${v.replace(/\s+/g, " ").slice(0, 120)}`);
      if (p.has_parts) walk(p.has_parts, depth + 1);
    }
  };
  walk(parts, 0);
  return [...new Set(out)];
}

/** The text of the sections that explain HOW something is built or works (design, structure, operation...), first paragraphs first. */
export function sectionText(sections: Part[] | undefined, maxChars: number, focus: string[] = []): string {
  const WANT = /design|overview|structure|anatomy|component|how|operation|function|mechanism|process|description|principle|stage|engine|propulsion|flight|cycle|physiology|biology/i;
  const paras = (s: Part, depth: number): string[] => (depth > 3 ? [] : (s.has_parts ?? []).flatMap((p) => (p.type === "paragraph" && p.value ? [p.value] : p.type === "section" ? paras(p, depth + 1) : [])));
  const keys = focus.map((k) => k.toLowerCase()).filter((k) => k.length > 2);
  const hits = (t: string) => { const l = t.toLowerCase(); return keys.reduce((n, k) => n + (l.includes(k) ? 1 : 0), 0); };
  // Without a question: the sections that explain how the thing works. With one: the sections and paragraphs that answer it (a
  // demonstration, a launch, an event), ranked by the question's own words, with how-it-works sections still preferred.
  const chosen = (sections ?? [])
    .filter((s) => s.name)
    .map((s, order) => {
      const ps = paras(s, 0);
      const want = WANT.test(s.name ?? "");
      if (!keys.length) return { s, order, score: want ? 1 : 0, body: ps.slice(0, 2) };
      const ranked = ps.map((p, i) => ({ p, i, h: hits(p) })).filter((x) => x.h > 0).sort((a, b) => b.h - a.h || a.i - b.i).slice(0, 2).sort((a, b) => a.i - b.i);
      const score = hits(s.name ?? "") * 3 + (ranked[0]?.h ?? 0) * 2 + (want ? 2 : 0);
      return { s, order, score, body: ranked.length ? ranked.map((x) => x.p) : want ? ps.slice(0, 2) : [] };
    })
    .filter((x) => x.score > 0 && x.body.length)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, 6);
  const text: string[] = [];
  let used = 0;
  for (const { s, body } of chosen) {
    const joined = body.join(" ").replace(/\s+/g, " ").trim();
    if (!joined) continue;
    const chunk = `${s.name}: ${joined}`.slice(0, Math.max(0, maxChars - used));
    if (!chunk) break;
    text.push(chunk);
    used += chunk.length;
  }
  return text.join("\n");
}

/**
 * Research grounded in Wikimedia Enterprise. The free search finds the right articles; Enterprise Structured Contents then reads the best
 * ones in depth: the abstract, the infobox as facts (sizes, stages, counts, dates) and the sections that explain how the thing is built and
 * how it works. That is what the director and the builder plan from (parts, proportions, real-world timing). Without a token, or when the
 * token is rejected, it quietly answers with the free search. Content is CC BY-SA: every result carries its source URL.
 */
export function wikimediaEnterpriseSearch(options: WikimediaEnterpriseOptions = {}): SearchFn {
  const lang = /^[a-z]{2,3}$/.test(options.lang ?? "en") ? (options.lang ?? "en") : "en";
  const doFetch = options.fetch ?? fetch;
  const base = wikipediaSearch({ lang, fetch: doFetch });
  const depth = Math.max(0, Math.min(4, options.depth ?? 2));
  const maxChars = Math.max(800, Math.min(8000, options.maxChars ?? 3500));
  const tokenOf = async () => (typeof options.token === "function" ? await options.token() : options.token) ?? null;
  return async (query, opts) => {
    const found = await base(query, opts);
    const token = depth ? await tokenOf().catch(() => null) : null;
    // No Enterprise access (no token, or it lapsed): still read the best articles in full from the public API.
    if (!token && found.length && depth) return Promise.resolve(wikipediaSearch({ lang, fetch: doFetch, deep: Math.min(depth, 2), maxChars })(query, opts)).catch(() => found);
    if (!token || !found.length) return found;
    const deep = await Promise.all(found.slice(0, depth).map(async (r): Promise<SearchResult> => {
      try {
        const name = encodeURIComponent(r.title.replace(/ /g, "_"));
        const call = (bearer: string) => doFetch(`https://api.enterprise.wikimedia.com/v2/structured-contents/${name}`, {
          method: "POST",
          signal: opts?.signal,
          headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ filters: [{ field: "is_part_of.identifier", value: `${lang}wiki` }], limit: 1 }),
        });
        let res = await call(token);
        // A rejected token (revoked, or expired early): tell the source, take a fresh one, try once more.
        const source = options.token as { invalidate?: (stale: string) => unknown } | undefined;
        if (res.status === 401 && typeof options.token === "function" && typeof source?.invalidate === "function") {
          await source.invalidate(token);
          const fresh = await tokenOf().catch(() => null);
          if (fresh && fresh !== token) res = await call(fresh);
        }
        if (!res.ok) return r;
        const list = (await res.json()) as Structured[];
        const a = Array.isArray(list) ? list[0] : undefined;
        if (!a) return r;
        const facts = infoboxFacts(a.infoboxes);
        const abstract = (a.abstract ?? r.snippet).replace(/\s+/g, " ").trim();
        const content = [
          abstract,
          facts.length ? `Facts (infobox): ${facts.join("; ")}` : "",
          sectionText(a.sections, Math.max(0, maxChars - abstract.length - 600), keywordsOf(query, 8)),
          `Source: ${a.url ?? r.url} (Wikipedia, ${a.license?.[0]?.name ?? "CC BY-SA 4.0"})`,
        ].filter(Boolean).join("\n").slice(0, maxChars);
        return { title: a.name ?? r.title, url: a.url ?? r.url, snippet: abstract.slice(0, 900), content };
      } catch {
        return r;
      }
    }));
    return [...deep, ...found.slice(depth)];
  };
}

export interface WikimediaCredentials {
  /** A current access token (24 hours). */
  accessToken?: string;
  /** With the username: refreshes the access token every day for 90 days. */
  refreshToken?: string;
  username?: string;
  /** Lets the provider log in by itself: a new refresh token every 90 days, so research never lapses. */
  password?: string;
  /** Where renewed tokens are kept so every process shares one (a Durable Object, KV...). Default: memory only. */
  store?: WikimediaTokenStore;
  fetch?: typeof fetch;
  /** Clock, for tests. */
  now?: () => number;
}

/** What a token store holds. `seed` remembers which configured refresh token the stored one came from. */
export interface WikimediaStoredTokens {
  accessToken?: string;
  refreshToken?: string;
  seed?: string;
  fails?: number;
  blockedUntil?: number;
  lastError?: string;
  renewedAt?: number;
  renewedBy?: "refresh" | "login";
  /** Expiry (ms) from the response's expires_in, used when the token is not a readable JWT. */
  accessExpiresAt?: number;
}

export interface WikimediaTokenStore {
  get(): Promise<WikimediaStoredTokens | null | undefined>;
  set(value: WikimediaStoredTokens): Promise<void>;
}

/** A snapshot for status pages: never contains a token. */
export interface WikimediaTokenStatus {
  source: "wikimedia-enterprise" | "wikipedia";
  /** Seconds the current access token has left (0 when there is none or it expired). */
  expiresInSec: number;
  /** How it will renew next: "refresh" (refresh token + username), "login" (username + password), or "none" (it will lapse). */
  renews: "refresh" | "login" | "none";
  renewedAt?: number;
  renewedBy?: "refresh" | "login";
  /** Short code of the last failure, e.g. "login-401", "refresh-400", "no-username", "network". */
  lastError?: string;
  /** While set, renewal is paused (after failures) so a wrong secret cannot hammer the login endpoint. */
  blockedUntil?: number;
}

/** A token source that can be told a token was rejected and can report its state. */
export type WikimediaTokenSource = (() => Promise<string | null>) & {
  /** The API rejected this token: drop it (only if it is still the current one) so the next call renews. */
  invalidate(stale: string): void;
  /** Load stored state (if any) without renewing, so `status()` reflects it. */
  ready(): Promise<void>;
  status(): WikimediaTokenStatus;
};

/** Seconds until a JWT expires (0 when unreadable). */
function expiresIn(jwt: string, nowMs = Date.now()): number {
  try {
    const payload = JSON.parse(atob(jwt.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as { exp?: number };
    return payload.exp ? Math.max(0, payload.exp - Math.floor(nowMs / 1000)) : 0;
  } catch {
    return 0;
  }
}

const tail = (v: string) => v.slice(-12);

/**
 * A token source for `wikimediaEnterpriseSearch` that stays valid: it uses the access token while it is fresh, refreshes it with the
 * refresh token (daily, as Wikimedia recommends), and logs in again only when the refresh token is gone or expired (about every 90 days).
 * Renewal is single-flight; failures back off (10 min, doubling, at most 6 h) so a wrong password never hammers the login endpoint.
 * With a `store`, renewed tokens survive restarts and are shared. Never throws.
 */
export function wikimediaTokenProvider(creds: WikimediaCredentials): WikimediaTokenSource {
  const doFetch = creds.fetch ?? fetch;
  const now = creds.now ?? Date.now;
  const seed = tail(creds.refreshToken ?? "");
  let state: WikimediaStoredTokens = { accessToken: creds.accessToken ?? "", refreshToken: creds.refreshToken ?? "", seed };
  let loaded = !creds.store;
  let pending: Promise<string | null> | null = null;

  const load = async () => {
    if (loaded) return;
    loaded = true;
    const kept = await creds.store!.get().catch(() => null);
    if (!kept) return;
    const keptRefresh = kept.refreshToken && (!creds.refreshToken || kept.seed === seed) ? kept.refreshToken : state.refreshToken;
    const keptLeft = kept.accessToken ? expiresIn(kept.accessToken, now()) || (kept.accessExpiresAt ? Math.floor((kept.accessExpiresAt - now()) / 1000) : 0) : 0;
    const useKept = keptLeft > expiresIn(state.accessToken ?? "", now());
    state = { ...kept, accessToken: useKept ? kept.accessToken : state.accessToken, accessExpiresAt: useKept ? kept.accessExpiresAt : undefined, refreshToken: keptRefresh, seed };
  };
  const save = () => (creds.store ? creds.store.set(state).catch(() => undefined) : Promise.resolve());
  const post = async (path: string, body: Record<string, string>) => {
    try {
      const res = await doFetch(`https://auth.enterprise.wikimedia.com/v1/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) return { error: `${path === "login" ? "login" : "refresh"}-${res.status}` };
      const json = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number };
      return json.access_token ? { json } : { error: `${path === "login" ? "login" : "refresh"}-empty` };
    } catch {
      return { error: "network" };
    }
  };
  const leftOf = (token: string | undefined): number => {
    if (!token) return 0;
    const jwt = expiresIn(token, now());
    if (jwt > 0) return jwt;
    return token === state.accessToken && state.accessExpiresAt ? Math.max(0, Math.floor((state.accessExpiresAt - now()) / 1000)) : 0;
  };
  const until = (json: { expires_in?: number }) => now() + Math.max(60, Math.min(7 * 86400, Number(json.expires_in) || 86400)) * 1000;
  const renews = (): WikimediaTokenStatus["renews"] => (creds.username && state.refreshToken ? "refresh" : creds.username && creds.password ? "login" : "none");

  const renew = async (): Promise<string | null> => {
    let error = "";
    if (state.refreshToken && creds.username) {
      const r = await post("token-refresh", { username: creds.username, refresh_token: state.refreshToken });
      if (r.json) { state = { ...state, accessToken: r.json.access_token, accessExpiresAt: until(r.json), fails: 0, blockedUntil: undefined, lastError: undefined, renewedAt: now(), renewedBy: "refresh" }; await save(); return state.accessToken ?? null; }
      error = r.error ?? "refresh-failed";
    }
    if (creds.username && creds.password) {
      const r = await post("login", { username: creds.username, password: creds.password });
      if (r.json) { state = { ...state, accessToken: r.json.access_token, accessExpiresAt: until(r.json), refreshToken: r.json.refresh_token ?? state.refreshToken, fails: 0, blockedUntil: undefined, lastError: undefined, renewedAt: now(), renewedBy: "login" }; await save(); return state.accessToken ?? null; }
      error = r.error ?? "login-failed";
    }
    if (!error) error = creds.username ? "no-refresh-token-or-password" : "no-username";
    const fails = (state.fails ?? 0) + 1;
    state = { ...state, fails, lastError: error, blockedUntil: now() + Math.min(6 * 3600_000, 10 * 60_000 * 2 ** (fails - 1)) };
    await save();
    return null;
  };

  const get = async (): Promise<string | null> => {
    await load();
    const left = leftOf(state.accessToken);
    if (state.accessToken && left > 120) return state.accessToken;
    if (state.blockedUntil && now() < state.blockedUntil) return left > 0 ? (state.accessToken ?? null) : null;
    pending ??= renew().finally(() => { pending = null; });
    return pending;
  };
  return Object.assign(get, {
    ready: load,
    invalidate(stale: string) {
      if (stale && stale === state.accessToken) state = { ...state, accessToken: "", accessExpiresAt: undefined };
    },
    status(): WikimediaTokenStatus {
      const left = leftOf(state.accessToken);
      return {
        source: left > 0 ? "wikimedia-enterprise" : "wikipedia",
        expiresInSec: left,
        renews: renews(),
        ...(state.renewedAt ? { renewedAt: state.renewedAt, renewedBy: state.renewedBy } : {}),
        ...(state.lastError ? { lastError: state.lastError } : {}),
        ...(state.blockedUntil && now() < state.blockedUntil ? { blockedUntil: state.blockedUntil } : {}),
      };
    },
  });
}
