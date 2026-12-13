import type { SearchFn, SearchResult } from "./types.js";
import { keywordsOf } from "./query.js";

export interface WikipediaSearchOptions {
  /** Language edition, default `en`. */
  lang?: string;
  /** Default result count. */
  limit?: number;
  /** Custom fetch (tests, proxies). */
  fetch?: typeof fetch;
  /**
   * Read the top N articles in full and keep the paragraphs that answer the question (with their section names), not only the
   * introduction: "what happened at the demo" lives in a History or Reveal section. Default 0 (introductions only).
   */
  deep?: number;
  /** Characters of content per deeply read article. Default 3,500. */
  maxChars?: number;
  /**
   * Who is asking, per the Wikimedia User-Agent policy: a name, a version and a way to reach you (a URL or an address). Wikimedia
   * throttles generic agents hard (every request answered 429 in a burst test; the same burst with contact details all passed).
   * Default {@link WIKIMEDIA_USER_AGENT}; set your own app's name and URL.
   */
  userAgent?: string;
}

/** A policy-compliant default for Wikimedia requests. Apps should pass their own name and URL instead. */
export const WIKIMEDIA_USER_AGENT = "netra-engine/0.2 (https://github.com/Amon20044/netra-generative-ui; research agent)";

/** One Wikimedia GET. A 429 is retried once after its Retry-After (at most 1.5s), so a short burst limit does not lose the search. */
export async function wikimediaGet(doFetch: typeof fetch, url: string, userAgent: string, signal?: AbortSignal): Promise<Response> {
  const init = { signal, headers: { accept: "application/json", "user-agent": userAgent, "api-user-agent": userAgent } };
  const res = await doFetch(url, init);
  if (res.status !== 429 || signal?.aborted) return res;
  const wait = Math.min(1500, Math.max(250, (Number(res.headers.get("retry-after")) || 0) * 1000 || 600));
  await res.body?.cancel().catch(() => undefined);
  await new Promise((r) => setTimeout(r, wait));
  return doFetch(url, init);
}

/** The paragraphs of a plain-text article that contain the question's words, in article order, each under its section name. */
export function answeringParagraphs(text: string, keys: string[], maxChars = 3500): string {
  const words = keys.map((k) => k.toLowerCase()).filter((k) => k.length > 2);
  let section = "";
  const paras: Array<{ section: string; text: string; i: number; hits: number }> = [];
  text.split(/\n+/).forEach((line, i) => {
    const h = /^\s*=+\s*(.+?)\s*=+\s*$/.exec(line);
    if (h) { section = h[1] ?? ""; return; }
    const t = line.trim();
    if (t.length < 60 || /^(references|see also|external links|notes|further reading)$/i.test(section)) return;
    paras.push({ section, text: t, i, hits: 0 });
  });
  // Words that appear almost everywhere (the article's own name) say little; rare ones (ramp, demo, thrusters) say what is asked.
  const df = new Map(words.map((w) => [w, paras.filter((p) => p.text.toLowerCase().includes(w)).length]));
  const weight = (w: string) => ((df.get(w) ?? 0) > Math.max(2, paras.length * 0.35) ? 0.15 : 1);
  for (const p of paras) { const l = p.text.toLowerCase(); p.hits = words.reduce((n, w) => n + (l.includes(w) ? weight(w) : 0), 0); }
  const chosen = paras.filter((p) => p.hits >= 0.5 && p.section).sort((a, b) => b.hits - a.hits || a.i - b.i).slice(0, 6).sort((a, b) => a.i - b.i);
  const out: string[] = [];
  let used = 0;
  for (const p of chosen) {
    const chunk = `${p.section}: ${p.text}`.slice(0, Math.max(0, maxChars - used));
    if (chunk.length < 40) break;
    out.push(chunk);
    used += chunk.length;
  }
  return out.join("\n");
}

/**
 * A keyless web search backed by Wikipedia's public API: ideal for "how does X
 * work" (propellers, trains, rockets). Only the search text is sent, nothing about
 * the user. Swap in Brave/Tavily/Bing by passing your own {@link SearchFn}.
 */
export function wikipediaSearch(options: WikipediaSearchOptions = {}): SearchFn {
  const lang = /^[a-z]{2,3}$/.test(options.lang ?? "en") ? (options.lang ?? "en") : "en";
  const doFetch = options.fetch ?? fetch;
  const ua = options.userAgent?.trim().slice(0, 200) || WIKIMEDIA_USER_AGENT;
  return async (query, opts) => {
    const limit = Math.min(8, Math.max(1, opts?.limit ?? options.limit ?? 4));
    const params = new URLSearchParams({
      action: "query", format: "json", origin: "*", generator: "search", gsrsearch: query.slice(0, 200), gsrlimit: String(limit),
      prop: "extracts|info", exintro: "1", explaintext: "1", exchars: "1200", inprop: "url", redirects: "1",
    });
    const res = await wikimediaGet(doFetch, `https://${lang}.wikipedia.org/w/api.php?${params}`, ua, opts?.signal);
    if (!res.ok) throw new Error(`wikipedia ${res.status}`);
    const json = (await res.json()) as { query?: { pages?: Record<string, { index?: number; title?: string; fullurl?: string; extract?: string }> } };
    const pages = Object.values(json.query?.pages ?? {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
    const results = pages
      .filter((p) => p.extract && p.fullurl)
      .map((p): SearchResult => ({ title: p.title ?? "", url: p.fullurl ?? "", snippet: (p.extract ?? "").slice(0, 900), content: p.extract }));
    const deep = Math.max(0, Math.min(3, options.deep ?? 0));
    if (deep) {
      const keys = keywordsOf(query, 8), max = Math.max(800, Math.min(8000, options.maxChars ?? 3500));
      await Promise.all(results.slice(0, deep).map(async (r) => {
        try {
          const full = new URLSearchParams({ action: "query", format: "json", origin: "*", prop: "extracts", explaintext: "1", exsectionformat: "wiki", redirects: "1", titles: r.title });
          const fr = await wikimediaGet(doFetch, `https://${lang}.wikipedia.org/w/api.php?${full}`, ua, opts?.signal);
          if (!fr.ok) return;
          const fj = (await fr.json()) as { query?: { pages?: Record<string, { extract?: string }> } };
          const text = Object.values(fj.query?.pages ?? {})[0]?.extract ?? "";
          const extra = answeringParagraphs(text, keys, max - Math.min(900, r.snippet.length));
          if (extra) r.content = `${r.snippet}\n${extra}`.slice(0, max);
        } catch { /* keep the introduction */ }
      }));
    }
    return results;
  };
}
