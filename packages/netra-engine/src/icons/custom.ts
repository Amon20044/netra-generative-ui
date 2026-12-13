import { registerIconSet, normalizeIconName, type IconSet } from "./registry.js";

/**
 * Your own icons, from plain SVG files. Give each a name and a short description; the model sees both in its icon catalogue and
 * picks the icon by meaning. Colors are taken out (they become `currentColor`) so the theme and the component's tone decide them,
 * exactly like the built-in set. Pass `keepColors` for a multi-color brand mark.
 *
 *   registerIcons({
 *     "acme-logo": { svg: acmeSvg, description: "Acme company logo" },
 *     "lab-flask": labSvg,
 *   });
 *
 * Then `{"type":"Icon","name":"acme-logo"}`, `<span data-icon="acme-logo"></span>` or `icon: "acme-logo"` on any component.
 */
export type CustomIcon = string | { svg: string; description?: string; tags?: string; keepColors?: boolean };

export interface RegisterIconsOptions {
  /** Set name, also usable as a prefix (`brand:acme-logo`). Default `custom`. */
  set?: string;
  /** Keep the SVG's own colors for every icon in this call. Default false. */
  keepColors?: boolean;
}

export interface RegisterIconsResult {
  added: string[];
  skipped: { name: string; reason: string }[];
}

const MAX_SVG = 24_000;
const ALLOWED = new Set(["g", "path", "circle", "ellipse", "line", "polyline", "polygon", "rect", "defs", "lineargradient", "radialgradient", "stop", "clippath", "mask", "use", "symbol", "svg"]);
const COLOR_ATTR = /\b(fill|stroke)\s*=\s*(["'])\s*(?!none\b|currentcolor\b|url\(|inherit\b|transparent\b)[^"']*\2/gi;
const COLOR_STYLE = /\b(fill|stroke)\s*:\s*(?!none\b|currentcolor\b|url\(|inherit\b|transparent\b)[^;"']+/gi;

/** Turn one SVG file into icon markup for a 24 x 24 box, or a reason it was refused. Pure string work; safe on server and client. */
export function prepareSvgIcon(svg: string, options: { id?: string; keepColors?: boolean } = {}): { node: string } | { error: string } {
  if (typeof svg !== "string" || !svg.trim()) return { error: "empty" };
  if (svg.length > MAX_SVG) return { error: `larger than ${MAX_SVG / 1000} KB` };
  const root = /<svg\b([^>]*)>([\s\S]*)<\/svg\s*>/i.exec(svg);
  if (!root) return { error: "no <svg> element" };
  const attrs = root[1] ?? "";
  const attr = (k: string) => new RegExp(`\\b${k}\\s*=\\s*(["'])([^"']*)\\1`, "i").exec(attrs)?.[2]?.trim();
  const num = (v?: string) => { const x = parseFloat(v ?? ""); return Number.isFinite(x) && x > 0 ? x : undefined; };
  const viewBox = attr("viewBox") ?? (num(attr("width")) && num(attr("height")) ? `0 0 ${num(attr("width"))} ${num(attr("height"))}` : "0 0 24 24");
  if (!/^[\d.\s,-]+$/.test(viewBox)) return { error: "bad viewBox" };

  let inner = (root[2] ?? "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|foreignObject|metadata|title|desc|image|a|iframe|animate\w*|set)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|style|foreignObject|image|iframe|animate\w*|set)\b[^>]*\/>/gi, "");
  // Only drawing elements survive; event handlers, outside links and CSS urls are removed.
  inner = inner.replace(/<\/?([a-zA-Z][\w:-]*)\b([^>]*)>/g, (tag, name: string, rest: string) => {
    if (!ALLOWED.has(name.toLowerCase())) return "";
    if (tag.startsWith("</")) return `</${name}>`;
    const clean = rest
      .replace(/\s(on\w+)\s*=\s*(["'])[\s\S]*?\2/gi, "")
      .replace(/\s(?:xlink:)?href\s*=\s*(["'])(?!#)[^"']*\1/gi, "")
      .replace(/\sstyle\s*=\s*(["'])([^"']*)\1/gi, (m, q: string, v: string) => (/url\((?!\s*#)|expression|@import|javascript:/i.test(v) ? "" : m))
      .replace(/\sclass\s*=\s*(["'])[^"']*\1/gi, "");
    return `<${name}${clean}>`;
  });
  // Ids are scoped to the icon so two icons with the same gradient id never collide.
  const scope = `ni-${normalizeIconName(options.id ?? "icon") || "icon"}-`;
  inner = inner.replace(/\bid\s*=\s*(["'])([^"']+)\1/g, (_m, q: string, v: string) => `id=${q}${scope}${v}${q}`)
    .replace(/url\(\s*#([^)\s]+)\s*\)/g, (_m, v: string) => `url(#${scope}${v})`)
    .replace(/\b((?:xlink:)?href)\s*=\s*(["'])#([^"']+)\2/g, (_m, k: string, q: string, v: string) => `${k}=${q}#${scope}${v}${q}`);

  const rootFill = attr("fill")?.toLowerCase(), rootStroke = attr("stroke")?.toLowerCase();
  const stroked = rootFill === "none" && Boolean(rootStroke && rootStroke !== "none");
  let paint: string;
  if (options.keepColors) {
    paint = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin"].map((k) => { const v = attr(k); return v && !/url\((?!\s*#)/i.test(v) ? ` ${k}="${v}"` : ""; }).join("") || ' fill="currentColor"';
  } else {
    inner = inner.replace(COLOR_ATTR, (_m, k: string) => `${k}="currentColor"`).replace(COLOR_STYLE, (_m, k: string) => `${k}:currentColor`);
    paint = stroked
      ? ` fill="none" stroke="currentColor"${attr("stroke-width") ? ` stroke-width="${attr("stroke-width")}"` : ""}${attr("stroke-linecap") ? ` stroke-linecap="${attr("stroke-linecap")}"` : ""}${attr("stroke-linejoin") ? ` stroke-linejoin="${attr("stroke-linejoin")}"` : ""}`
      : ' fill="currentColor" stroke="none"';
  }
  if (!/<(path|circle|ellipse|line|polyline|polygon|rect|use)\b/i.test(inner)) return { error: "nothing to draw" };
  return { node: `<svg x="0" y="0" width="24" height="24" viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet"${paint}>${inner.trim()}</svg>` };
}

/** Build an {@link IconSet} from SVG files (for a plugin's `icons`, or to register yourself). */
export function iconSetFromSvgs(icons: Record<string, CustomIcon>, options: { keepColors?: boolean } = {}): { set: IconSet; result: RegisterIconsResult } {
  const set: IconSet = { nodes: {}, tags: {}, descriptions: {} };
  const result: RegisterIconsResult = { added: [], skipped: [] };
  for (const [raw, value] of Object.entries(icons ?? {}).slice(0, 500)) {
    const name = normalizeIconName(raw);
    if (!name) { result.skipped.push({ name: raw, reason: "bad name" }); continue; }
    const spec = typeof value === "string" ? { svg: value } : value ?? { svg: "" };
    const out = prepareSvgIcon(spec.svg, { id: name, keepColors: spec.keepColors ?? options.keepColors });
    if ("error" in out) { result.skipped.push({ name: raw, reason: out.error }); continue; }
    set.nodes[name] = out.node;
    const description = (spec.description ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (description) set.descriptions![name] = description;
    set.tags![name] = `${name.replace(/-/g, " ")} ${description} ${spec.tags ?? ""}`.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
    result.added.push(name);
  }
  return { set, result };
}

/**
 * Register your own icons. They answer to their plain names everywhere icons are accepted, and the model is told what each means.
 * Calling again with the same set name replaces that set.
 */
export function registerIcons(icons: Record<string, CustomIcon>, options: RegisterIconsOptions = {}): RegisterIconsResult {
  const setName = (options.set ?? "custom").toLowerCase().replace(/[^a-z0-9]/g, "") || "custom";
  const { set, result } = iconSetFromSvgs(icons, options);
  if (result.added.length) registerIconSet(setName, set, { preferred: true });
  return result;
}
