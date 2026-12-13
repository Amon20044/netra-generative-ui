import { CORE_ICON_CATEGORIES, CORE_ICON_NODES, CORE_ICON_TAGS } from "./data/core.js";
import { LEGACY_ICON_ALIASES, SUBJECT_ICON_ALIASES } from "./aliases.js";

/**
 * Icon registry: `lucide:arrow-right` renders that icon, and anything that is not
 * an exact name is PREDICTED, never left blank (the reconciling layer).
 *
 * The core catalogue (~280 icons) ships in the main bundle and is what the model
 * is shown. The full Lucide set (2,000+ icons) is opt-in:
 *
 *   import { registerLucideAll } from "netra-engine/icons";
 *   registerLucideAll();
 *
 * Other libraries plug in through {@link registerIconSet}.
 */

export interface IconSet {
  /** name to inner SVG markup (viewBox 0 0 24 24, stroke-based like Lucide). */
  nodes: Record<string, string>;
  /** name to space-separated search keywords; improves prediction. */
  tags?: Record<string, string>;
  /** alternative name to canonical name. */
  aliases?: Record<string, string>;
  /** name to a one-line meaning shown to the model in the icon catalogue ("Acme logo, use for the company"). */
  descriptions?: Record<string, string>;
}

interface PreparedSet extends IconSet {
  index?: SetIndex;
}

interface SetIndex {
  names: string[];
  /** token to [name, weight][] for name tokens (3) and tag words (1). */
  tokens: Map<string, Array<[string, number]>>;
  /** sorted-token signature to name (`right-arrow` finds `arrow-right`). */
  signatures: Map<string, string>;
  /** hyphen-free spelling to name (`sunrise`, `sun-rise`, `SunRise` all find `sunrise`). */
  compact: Map<string, string>;
  nameTokens: Map<string, string[]>;
}

export interface ResolvedIcon {
  set: string;
  /** Canonical name inside the set. */
  name: string;
  /** What was asked for, normalised. */
  requested: string;
  /** False when the requested name did not exist and `name` is the closest match. */
  exact: boolean;
}

const sets = new Map<string, PreparedSet>();
let defaultSet = "lucide";
const resolveCache = new Map<string, ResolvedIcon>();
const svgCache = new Map<string, string>();
const CACHE_LIMIT = 4_000;

/** Fallback when nothing at all matches: a neutral, recognisable glyph. */
const FALLBACK = "circle";

/**
 * Icon sets that exist only while one request renders (a tenant's plugin icons). Rendering is synchronous, so a scoped overlay is
 * safe; it never leaks into the shared registry or its caches, and other requests never see it.
 */
let overlay: Map<string, PreparedSet> | null = null;
const setOf = (name: string): PreparedSet | undefined => overlay?.get(name) ?? sets.get(name);

export function withIconSets<T>(extra: Record<string, IconSet> | undefined, fn: () => T): T {
  if (!extra || !Object.keys(extra).length) return fn();
  const outer = overlay;
  const next = new Map(outer ?? []);
  for (const [name, set] of Object.entries(extra)) next.set(name.toLowerCase(), { ...set });
  overlay = next;
  try {
    return fn();
  } finally {
    overlay = outer;
  }
}

/** Sets whose names are found without a prefix (your own icons), checked before the default set. */
const preferred = new Set<string>();

export function registerIconSet(name: string, set: IconSet, options: { default?: boolean; preferred?: boolean } = {}): void {
  sets.set(name.toLowerCase(), { ...set });
  if (options.default) defaultSet = name.toLowerCase();
  if (options.preferred) preferred.add(name.toLowerCase());
  resolveCache.clear();
  svgCache.clear();
}

export function setDefaultIconSet(name: string): void {
  if (sets.has(name.toLowerCase())) defaultSet = name.toLowerCase();
}

export function listIconSets(): string[] {
  return [...sets.keys()];
}

/** Names available in a set (defaults to the default set). */
export function listIcons(set = defaultSet): string[] {
  return Object.keys(sets.get(set)?.nodes ?? {});
}

// Subject aliases whose target is not in the core set are dropped here (the full set registers them all).
registerIconSet("lucide", { nodes: CORE_ICON_NODES, tags: CORE_ICON_TAGS, aliases: { ...Object.fromEntries(Object.entries(SUBJECT_ICON_ALIASES).filter(([, t]) => Boolean((CORE_ICON_NODES as Record<string, unknown>)[t]))), ...LEGACY_ICON_ALIASES } }, { default: true });

// ------------------------------------------------------------ normalisation

/** `ArrowRight`, `arrow_right`, `Arrow Right`, `lucide:arrow-right-icon` all become `arrow-right`. */
export function normalizeIconName(raw: string): string {
  return raw
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[\s_/]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .replace(/(^icon-|-icon$)/g, "");
}

function splitRef(ref: string): { set: string; name: string } {
  const cleaned = ref.trim().replace(/^\[|\]$/g, "").trim();
  const m = /^([a-z][a-z0-9]*)[:/](.+)$/i.exec(cleaned);
  if (m && setOf((m[1] ?? "").toLowerCase())) return { set: (m[1] ?? "").toLowerCase(), name: m[2] ?? "" };
  // `lucide-arrow-right`
  const dash = /^([a-z][a-z0-9]*)-(.+)$/i.exec(cleaned);
  if (dash && setOf((dash[1] ?? "").toLowerCase()) && !setOf(defaultSet)?.nodes[normalizeIconName(cleaned)]) {
    return { set: (dash[1] ?? "").toLowerCase(), name: dash[2] ?? "" };
  }
  // Your own icons answer to their plain names (`acme-logo`), before the default set is searched.
  if (preferred.size || overlay) {
    const want = normalizeIconName(cleaned);
    for (const s of [...(overlay?.keys() ?? []), ...preferred]) if (setOf(s)?.nodes[want]) return { set: s, name: cleaned };
  }
  return { set: defaultSet, name: cleaned };
}

const tokensOf = (name: string): string[] => name.split("-").filter(Boolean);

function stem(token: string): string {
  if (token.length > 4 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  if (token.length > 5 && token.endsWith("ing")) return token.slice(0, -3);
  return token;
}

// ------------------------------------------------------------ prediction

function buildIndex(set: PreparedSet): SetIndex {
  const names = Object.keys(set.nodes);
  const tokens = new Map<string, Array<[string, number]>>();
  const signatures = new Map<string, string>();
  const compact = new Map<string, string>();
  const nameTokens = new Map<string, string[]>();
  const add = (token: string, name: string, weight: number) => {
    const list = tokens.get(token);
    if (list) list.push([name, weight]);
    else tokens.set(token, [[name, weight]]);
  };
  for (const name of names) {
    const parts = tokensOf(name);
    nameTokens.set(name, parts);
    signatures.set([...parts].sort().join("-"), name);
    compact.set(name.replace(/-/g, ""), name);
    for (const t of new Set(parts.map(stem))) add(t, name, 3);
    const tagText = set.tags?.[name];
    if (tagText) {
      const seen = new Set<string>();
      for (const w of tagText.split(/[\s-]+/)) {
        const t = stem(w.toLowerCase().replace(/[^a-z0-9]/g, ""));
        if (t.length > 1 && !seen.has(t)) {
          seen.add(t);
          add(t, name, 1);
        }
      }
    }
  }
  return { names, tokens, signatures, compact, nameTokens };
}

function levenshtein(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min((prev[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
      row.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length] ?? max + 1;
}

/** Top-1 prediction for a name that does not exist. Deterministic; never throws. */
function predict(set: PreparedSet, requested: string): string | null {
  const index = (set.index ??= buildIndex(set));
  let queryTokens = [...new Set(tokensOf(requested).map(stem))];
  if (!queryTokens.length) return null;
  // Glued words ("piechart", "linegraph"): split an unknown word into two known ones.
  queryTokens = queryTokens.flatMap((q) => {
    if (index.tokens.has(q) || q.length < 6) return [q];
    for (let i = 3; i <= q.length - 3; i++) { const a = stem(q.slice(0, i)), b = stem(q.slice(i)); if (index.tokens.has(a) && index.tokens.has(b)) return [a, b]; }
    return [q];
  });
  // A compound name ("traction-motor", "main-transformer") whose head word is a known subject: the head noun (last) first.
  const raw = tokensOf(requested);
  for (const w of [...raw].reverse()) { const t = set.aliases?.[w] ?? set.aliases?.[stem(w)]; if (t && set.nodes[t]) return t; }
  // Typos only for longer words (one slip in 6+ letters, two in 9+): a short real word ("wire", "axle", "rail") is not a misspelling.
  const typoBudget = (s: string) => (s.length >= 9 ? 3 : s.length >= 6 ? 2 : 0);

  // A misspelling shares no whole word with anything: try the closest spelling first.
  if (!queryTokens.some((q) => index.tokens.has(q)) && typoBudget(requested.replace(/-/g, ""))) {
    const compact = requested.replace(/-/g, "");
    let closest: string | null = null;
    let distance = typoBudget(compact);
    for (const name of index.names) {
      const d = levenshtein(compact, name.replace(/-/g, ""), distance);
      if (d < distance || (d === distance && closest !== null && name < closest)) {
        closest = name;
        distance = d;
      }
    }
    if (closest) return closest;
  }

  const scores = new Map<string, number>();
  const bump = (name: string, amount: number) => scores.set(name, (scores.get(name) ?? 0) + amount);
  queryTokens.forEach((q, position) => {
    // Earlier words are the head of the phrase ("rocket ship" is a rocket), so they count slightly more.
    const lead = 1 + 0.08 * (queryTokens.length - position - 1);
    const exact = index.tokens.get(q);
    if (exact) {
      for (const [name, weight] of exact) bump(name, weight * lead);
    } else if (q.length >= 3) {
      // Prefix either way (`chart` finds `charts`, `arrows` finds `arrow`), at half weight.
      for (const [token, list] of index.tokens) {
        // similar lengths only: "charts" finds "chart", but "catenary" never finds "cat"
        if (token.length >= 3 && Math.min(token.length, q.length) / Math.max(token.length, q.length) >= 0.6 && (token.startsWith(q) || q.startsWith(token))) {
          for (const [name, weight] of list) bump(name, weight * 0.5 * lead);
        }
      }
    }
  });

  let best: string | null = null;
  let bestScore = 0;
  for (const [name, raw] of scores) {
    const parts = index.nameTokens.get(name) ?? [];
    const unmatched = parts.filter((p) => !queryTokens.includes(stem(p))).length;
    const score = raw - 0.45 * unmatched - 0.01 * name.length;
    if (score > bestScore || (score === bestScore && best !== null && (name.length < best.length || (name.length === best.length && name < best)))) {
      best = name;
      bestScore = score;
    }
  }
  if (best) return best;

  // No shared word at all: treat it as a typo and take the closest spelling (longer words only, see typoBudget).
  let closest: string | null = null;
  const compact = requested.replace(/-/g, "");
  let distance = typoBudget(compact);
  if (!distance) return null;
  for (const name of index.names) {
    const d = levenshtein(compact, name.replace(/-/g, ""), distance);
    if (d < distance || (d === distance && closest !== null && name < closest)) {
      closest = name;
      distance = d;
    }
  }
  return closest;
}

// ------------------------------------------------------------ resolve + render

/** Resolve any reference to a real icon. Exact, alias, reordered words, then prediction. */
export function resolveIcon(ref: string): ResolvedIcon {
  const cached = overlay ? undefined : resolveCache.get(ref);
  if (cached) return cached;

  const { set: setName, name: rawName } = splitRef(ref);
  const set = setOf(setName) ?? setOf(defaultSet);
  const requested = normalizeIconName(rawName);
  let result: ResolvedIcon;

  if (!set || !requested) {
    result = { set: setName, name: FALLBACK, requested, exact: false };
  } else {
    const hit = (name: string | undefined): name is string => Boolean(name && set.nodes[name]);
    const index = (set.index ??= buildIndex(set));
    const stemmed = tokensOf(requested).map(stem).join("-");
    const candidates = [
      requested,
      set.aliases?.[requested],
      requested.replace(/-\d+$/, ""),
      set.aliases?.[requested.replace(/-\d+$/, "")],
      index.signatures.get([...tokensOf(requested)].sort().join("-")),
      index.compact.get(requested.replace(/-/g, "")),
      set.aliases?.[stemmed],
    ];
    const found = candidates.find(hit);
    if (found) {
      result = { set: setName, name: found, requested, exact: found === requested };
    } else {
      const guess = predict(set, requested);
      result = { set: setName, name: guess && set.nodes[guess] ? guess : set.nodes[FALLBACK] ? FALLBACK : (index.names[0] ?? FALLBACK), requested, exact: false };
    }
  }

  if (overlay) return result; // request-scoped sets are never cached in the shared caches
  if (resolveCache.size > CACHE_LIMIT) resolveCache.clear();
  resolveCache.set(ref, result);
  return result;
}

export interface RenderIconOptions {
  /** CSS size or number of px. Default `1em` so icons track the text size. */
  size?: number | string;
  strokeWidth?: number;
  className?: string;
}

/** Inline `<svg>` for a reference. Never throws; always returns a drawable icon. */
export function renderIconSvg(ref: string, options: RenderIconOptions = {}): string {
  const { size = "1em", strokeWidth = 2, className = "nx-icon-svg" } = options;
  const key = `${ref}|${size}|${strokeWidth}|${className}`;
  const cached = overlay ? undefined : svgCache.get(key);
  if (cached) return cached;
  let svg: string;
  try {
    const { set, name } = resolveIcon(ref);
    const inner = setOf(set)?.nodes[name] ?? setOf(defaultSet)?.nodes[FALLBACK] ?? "";
    svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" class="${className}" aria-hidden="true" focusable="false">${inner}</svg>`;
  } catch {
    svg = "";
  }
  if (overlay) return svg;
  if (svgCache.size > CACHE_LIMIT) svgCache.clear();
  svgCache.set(key, svg);
  return svg;
}

/** `<span class="nx-icon">` wrapper used by templates and the placeholder resolver. */
export function renderIcon(ref: string, options: RenderIconOptions = {}): string {
  const { name, exact, set } = resolveIcon(ref);
  return `<span class="nx-icon" data-icon-name="${set}:${name}"${exact ? "" : " data-icon-predicted"}>${renderIconSvg(ref, options)}</span>`;
}

const PLACEHOLDER =
  /<(span|i)\b([^>]*?)\sdata-(?:icon|lucide)\s*=\s*(["'])([^"']*)\3([^>]*)>\s*<\/\1\s*>/gi;

/**
 * Replace every empty `<span data-icon="lucide:name"></span>` (or Lucide's own
 * `<i data-lucide="name"></i>`) with the inline SVG. Pure string work, no DOM, so it
 * is safe on server, client and mid-stream (an unfinished tag is simply not matched).
 * If anything goes wrong the original HTML is returned untouched.
 */
export function resolveIcons(html: string): string {
  if (!html.includes("data-icon") && !html.includes("data-lucide")) return html;
  try {
    return html.replace(PLACEHOLDER, (_m, _tag: string, before: string, _q: string, ref: string, after: string) => {
      const attrs = `${before}${after}`.trim();
      const { name, set, exact } = resolveIcon(ref);
      const hasClass = /\bclass\s*=/.test(attrs);
      const classed = hasClass
        ? attrs.replace(/\bclass\s*=\s*(["'])([^"']*)\1/, (_c, q: string, v: string) => `class=${q}${/\bnx-icon\b/.test(v) ? v : `nx-icon ${v}`}${q}`)
        : `class="nx-icon" ${attrs}`;
      return `<span ${classed.trim()} data-icon-name="${set}:${name}"${exact ? "" : " data-icon-predicted"}>${renderIconSvg(ref)}</span>`;
    });
  } catch {
    return html;
  }
}

// ------------------------------------------------------------ prompt catalogue

/** Compact catalogue of the core set for the LLM context, grouped by category, led by your own icons and what each one means. */
export function buildIconCatalog(): string {
  const own: string[] = [];
  const mine = new Map<string, PreparedSet>([...sets].filter(([k]) => preferred.has(k)));
  for (const [k, v] of overlay ?? []) mine.set(k, v);
  for (const [, set] of mine) for (const name of Object.keys(set.nodes).slice(0, 120)) own.push(set.descriptions?.[name] ? `${name} (${set.descriptions[name]})` : name);
  const head = own.length ? `Your own icons, use these first when one fits: ${own.join(", ")}\n` : "";
  return head + buildCoreCatalog();
}

function buildCoreCatalog(): string {
  // Each name once: a name already listed under an earlier category is not repeated (the model needs the name, not the shelf).
  const seen = new Set<string>();
  const lines = Object.entries(CORE_ICON_CATEGORIES).map(([category, names]) => {
    const fresh = names.filter((n) => sets.get("lucide")?.nodes[n] && !seen.has(n));
    for (const n of fresh) seen.add(n);
    return fresh.length ? `${category}: ${fresh.join(" ")}` : "";
  });
  return lines.filter(Boolean).join("\n");
}
