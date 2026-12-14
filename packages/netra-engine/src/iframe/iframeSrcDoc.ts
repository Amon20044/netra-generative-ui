import { EDGE_FADE_CSS } from "../styles/edgeFade.js";
import { CONTROL_RUNTIME_TAG } from "./controlRuntime.js";
import { DESIGN_PROBE_TAG } from "./designProbe.js";
import { sanitizeHtml } from "../sanitizer/sanitizeHtml.js";
import { cleanArtifactHtml } from "../artifacts/artifactEnvelope.js";
import type { HtmlArtifactPreviewOptions } from "../types/client.js";
import type { ArtifactTheme } from "../types/artifact.js";
import {
  DEFAULT_SANDBOX,
  FORBIDDEN_SANDBOX_TOKENS,
  SANDBOX_TOKENS,
} from "../constants/sandbox.js";
import { trustedModuleCdnOrigins } from "../constants/trustedCdnHosts.js";
import { ownsSlider, PRIMITIVES_STYLE_TAG, RANGE_CSS, RANGE_RUNTIME, usesControls } from "../styles/primitives.js";
import { resolveIcons } from "../icons/registry.js";
import { getPluginCss } from "../plugins/plugin.js";
import { layoutGuard } from "./layoutGuard.js";
import { build3dHead, uses3D } from "../three/inject.js";
import { buildDiagramHead, buildDiagramStyles, protectDiagramSource, usesDiagram } from "../diagram/mermaid.js";
import { buildKatexHead, usesFormula, KATEX_CSS } from "../math/katex.js";
import { buildQuizHead, usesQuiz } from "../quiz/index.js";
import { buildUiKitHead, usesUiKit } from "../uikit/index.js";
import {
  GUARD_RUNTIME_TAG,
  MOTION_RUNTIME_TAG,
  MOTION_STYLE_TAG,
  usesMotion,
  usesMotionRuntime,
} from "../styles/motion.js";

/**
 * Minimal reset injected for the framed (pure artifact) path: margin/box-sizing
 * only. It must NOT force a background — a standalone artifact owns its own
 * background (often set inline on <html>/<body>), and an !important transparent
 * rule here would override it and reveal the card surface (a white sheet in
 * light mode). Camouflage transparency is handled separately by
 * {@link inlineCamouflageHtml}.
 */
// The `height:auto/min-height:0 !important` neutralizes viewport-relative root
// heights (height:100%, min-height:100vh) an artifact may set: the preview iframe
// auto-sizes to content, so those would otherwise collapse the frame to ~0 and
// nothing would show. `!important` is required to beat an inline <html style="">.
const FONT_STACK = `var(--nx-font,var(--font,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif))`;
const FIT_BASE = `<style data-nx-fit>html,body{height:auto!important;min-height:0!important}</style>`;
const SEAMLESS_BASE = `<style>html,body{margin:0;padding:0;height:auto!important;min-height:0!important;font-family:${FONT_STACK}}*{box-sizing:border-box;}button,input,select,textarea{font-family:inherit}</style>`;

// Custom, theme-aware scrollbars for any scroll containers INSIDE the artifact
// (e.g. .scroll-x wide tables). The host page's scrollbar CSS can't reach into
// the iframe document, so we inject our own — tinted from the artifact's
// --foreground so it matches whatever palette the artifact/theme uses, with a
// neutral fallback when no theme variable is present.
const SCROLLBAR_CSS = `<style>
*{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--foreground,var(--fg,#9aa0ab)) 28%,transparent) transparent}
*::-webkit-scrollbar{width:10px;height:10px}
*::-webkit-scrollbar-track{background:transparent}
*::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--foreground,var(--fg,#9aa0ab)) 28%,transparent);border-radius:999px;border:2px solid transparent;background-clip:content-box}
*::-webkit-scrollbar-thumb:hover{background:color-mix(in srgb,var(--foreground,var(--fg,#9aa0ab)) 48%,transparent);background-clip:content-box}
*::-webkit-scrollbar-corner{background:transparent}
</style>`;

/**
 * The content's own height, never the frame's: `documentElement.scrollHeight` is at least the iframe's current height, so measuring with
 * it lets a frame grow but never shrink (a taller interim state while streaming, or the first seed height, stayed as blank space).
 * The bottom of the body and of its direct children (margins included) is what the reader sees. Shared by the bridge and the host hook.
 */
export const CONTENT_HEIGHT_JS = `function(d){var b=d.body;if(!b)return 0;var w=d.defaultView||window,cs=w.getComputedStyle(b),y=w.scrollY||0,bottom=b.getBoundingClientRect().bottom+(parseFloat(cs.marginBottom)||0)+(parseFloat(cs.paddingBottom)||0)*0;for(var i=0;i<b.children.length;i++){var c=b.children[i];if(/^(SCRIPT|STYLE|LINK|META|TEMPLATE)$/.test(c.tagName))continue;var r=c.getBoundingClientRect();if(!r.width&&!r.height)continue;var s=w.getComputedStyle(c);if(s.position==="fixed")continue;bottom=Math.max(bottom,r.bottom+(parseFloat(s.marginBottom)||0))}return Math.ceil(bottom+y)}`;

const RESIZE_BRIDGE_SCRIPT = `<script>
(() => {
  const type = "netra-artifact:resize";
  const contentHeight = ${CONTENT_HEIGHT_JS};
  let last = 0;
  const measure = () => {
    try {
      const height = contentHeight(document);
      if (height > 0 && Math.abs(height - last) > 1) { last = height; parent.postMessage({ type, height }, "*"); }
    } catch {}
  };
  let raf = 0;
  const soon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; measure(); }); };
  const start = () => {
    measure();
    try {
      // The body (content changes) and the root (the frame's width changes, so text reflows on a phone) are both watched.
      const ro = new ResizeObserver(soon);
      ro.observe(document.documentElement);
      if (document.body) ro.observe(document.body);
      if (document.body) new MutationObserver(soon).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden", "open"] });
    } catch {}
    // Late layout settles after the final <style>, web fonts, images and diagrams: keep re-measuring for a short window.
    [60, 240, 600, 1200, 2500, 5000].forEach((ms) => setTimeout(measure, ms));
    try { document.fonts && document.fonts.ready.then(measure); } catch {}
    document.addEventListener("load", soon, true);
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
  window.addEventListener("load", measure);
})();
</script>`;

/** Relative luminance (WCAG) of a hex or rgb()/rgba() colour, or null for any other notation. */
function luminanceOf(color: string): number | null {
  const c = color.trim().toLowerCase();
  let rgb: number[] = [];
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(c)?.[1];
  if (hex) {
    const h = hex.length <= 4 ? [...hex].map((x) => x + x).join("") : hex;
    rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else {
    const fn = /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)/.exec(c);
    if (fn) rgb = fn.slice(1, 4).map((v = "") => (v.endsWith("%") ? (parseFloat(v) * 255) / 100 : parseFloat(v)));
  }
  if (rgb.length !== 3 || rgb.some((v) => !Number.isFinite(v))) return null;
  const lin = rgb.map((v) => { const x = Math.min(255, Math.max(0, v)) / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * (lin[0] ?? 0) + 0.7152 * (lin[1] ?? 0) + 0.0722 * (lin[2] ?? 0);
}

/** Luminance where black and white text have the same contrast: darker surfaces read best with light text. */
const EQUAL_CONTRAST_LUMINANCE = Math.sqrt(1.05 * 0.05) - 0.05;

/**
 * The colour scheme a theme asks for. A theme that names light or dark is taken at its word. Otherwise the scheme is
 * read from its background (a dark background means a dark scheme) or, failing that, from its text colour, so every
 * token that switches with the scheme agrees with the colours the host passed.
 */
export function themeScheme(theme?: ArtifactTheme): "light" | "dark" | undefined {
  if (!theme) return undefined;
  if (theme.colorScheme === "light" || theme.colorScheme === "dark") return theme.colorScheme;
  const bg = theme.background ? luminanceOf(theme.background) : null;
  if (bg != null) return bg < EQUAL_CONTRAST_LUMINANCE ? "dark" : "light";
  const fg = theme.foreground ? luminanceOf(theme.foreground) : null;
  if (fg != null) return fg < EQUAL_CONTRAST_LUMINANCE ? "light" : "dark";
  return undefined;
}

/** Palette and custom tokens of a theme as CSS declarations. Values that could break out of a declaration are dropped. */
function extraThemeVars(theme: ArtifactTheme): string[] {
  const safe = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 120 && !/[;{}<>\\]|\/\*|url\s*\(/i.test(v);
  const out: string[] = [];
  (Array.isArray(theme.palette) ? theme.palette : []).slice(0, 6).forEach((c, i) => { if (safe(c)) out.push(`--palette-${i + 1}:${c}`); });
  for (const [k, v] of Object.entries(theme.tokens ?? {}).slice(0, 24)) if (/^--[a-z][\w-]{0,40}$/i.test(k) && safe(v)) out.push(`${k}:${v}`);
  return out;
}

/**
 * Render a host {@link ArtifactTheme} into a `<style>` block exposing its values
 * as CSS custom properties inside the iframe, plus sensible base color/font so
 * artifacts inherit the host look. Background is intentionally left transparent
 * (the host surface shows through — essential for seamless mode).
 */
export function themeToCss(theme: ArtifactTheme): string {
  const vars: string[] = [];
  const push = (name: string, value?: string) => {
    if (value) vars.push(`${name}:${value}`);
  };
  push("--background", theme.background);
  push("--foreground", theme.foreground);
  push("--primary", theme.primary);
  push("--accent", theme.accent);
  push("--muted", theme.muted);
  push("--border", theme.border);
  push("--surface", theme.surface);
  push("--radius", theme.radius);
  push("--font", theme.fontFamily);
  vars.push(...extraThemeVars(theme));

  const scheme = themeScheme(theme);
  const root = vars.length || scheme ? `:root{${[scheme ? `color-scheme:${scheme}` : "", ...vars].filter(Boolean).join(";")}}` : "";
  const base: string[] = [];
  if (theme.foreground) base.push("color:var(--foreground)");
  if (theme.fontFamily) base.push("font-family:var(--font)");
  const baseRule = base.length ? `html,body{${base.join(";")}}` : "";
  if (!root && !baseRule) return "";
  return `<style>${root}${baseRule}</style>`;
}

/** True if the string already looks like a full HTML document. */
function isFullDocument(html: string): boolean {
  return /<html[\s>]/i.test(html) || /<!DOCTYPE/i.test(html);
}

function injectIntoHead(doc: string, injection: string): string {
  if (/<\/head\s*>/i.test(doc)) {
    return doc.replace(/<\/head\s*>/i, `${injection}</head>`);
  }
  if (/<head[^>]*>/i.test(doc)) {
    return doc.replace(/<head([^>]*)>/i, `<head$1>${injection}`);
  }
  if (/<html[^>]*>/i.test(doc)) {
    return doc.replace(/<html([^>]*)>/i, `<html$1><head>${injection}</head>`);
  }
  return injection + doc;
}

function themeToInlineVars(theme?: ArtifactTheme): string {
  if (!theme) return "";
  const vars: string[] = [];
  const push = (name: string, value?: string) => {
    if (value) vars.push(`${name}:${value}`);
  };
  push("--background", theme.background);
  push("--foreground", theme.foreground);
  push("--primary", theme.primary);
  push("--accent", theme.accent);
  push("--muted", theme.muted);
  push("--border", theme.border);
  push("--surface", theme.surface);
  push("--radius", theme.radius);
  push("--font", theme.fontFamily);
  vars.push(...extraThemeVars(theme));
  return vars.join(";");
}

function normalizeCamouflageHtml(html: string): string {
  return html
    .replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (_tag, attrs: string, css: string) => {
      return `<style${attrs}>${normalizeCamouflageCss(css)}</style>`;
    })
    .replace(/\sstyle\s*=\s*(["'])([\s\S]*?)\1/gi, (_attr, quote: string, css: string) => {
      const normalized = normalizeInlineCamouflageStyle(css);
      return normalized ? ` style=${quote}${normalized}${quote}` : "";
    });
}

const CAMOUFLAGE_TAGS = /<(html|body|main|section|article|aside|header|footer|nav|form|div)\b([^>]*)>/gi;

function appendInlineStyle(attrs: string, style: string): string {
  if (!style) return attrs;
  // A font stack like `Inter, "Segoe UI"` contains double quotes: inside style="..." they would end the attribute early and silently drop the
  // rest (the page then fell back to the browser's serif). Single quotes are equivalent in CSS.
  style = style.replace(/"/g, "'");
  const styleAttr = attrs.match(/\sstyle\s*=\s*(["'])([\s\S]*?)\1/i);
  if (!styleAttr) return `${attrs} style="${style}"`;

  const quote = styleAttr[1] ?? `"`;
  const existing = styleAttr[2]?.trim();
  const merged = existing ? `${existing};${style}` : style;
  return attrs.replace(/\sstyle\s*=\s*(["'])([\s\S]*?)\1/i, ` style=${quote}${merged}${quote}`);
}

function inlineCamouflageHtml(html: string, theme?: ArtifactTheme): string {
  const themeVars = themeToInlineVars(theme);
  const scheme = themeScheme(theme) ?? "light dark";
  const rootStyle = [
    themeVars,
    "margin:0!important",
    "padding:0!important",
    "background:transparent!important",
    "background-color:transparent!important",
    "background-image:none!important",
    `color-scheme:${scheme}!important`,
    "box-sizing:border-box",
    // The page's font, not the browser's default serif: every visual looks native to the site it sits in.
    "font-family:var(--font,var(--nx-font,ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif))",
    // Inline artifacts are auto-sized to their CONTENT; viewport-relative root
    // heights (height:100%, min-height:100vh) would collapse the frame to ~0.
    "height:auto!important",
    "min-height:0!important",
    "color:var(--foreground,#f4f4f8)!important",
  ]
    .filter(Boolean)
    .join(";");
  const bodyStyle = [
    "margin:0!important",
    "padding:0!important",
    "background:transparent!important",
    "background-color:transparent!important",
    "background-image:none!important",
    "box-sizing:border-box",
    "font-family:var(--font,var(--nx-font,ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif))",
    "height:auto!important",
    "min-height:0!important",
    "color:var(--foreground,#f4f4f8)!important",
  ]
    .filter(Boolean)
    .join(";");
  return html.replace(CAMOUFLAGE_TAGS, (tag, name: string, attrs: string) => {
    const lowerName = name.toLowerCase();
    if (lowerName === "html") return `<${name}${appendInlineStyle(attrs, rootStyle)}>`;
    if (lowerName === "body") return `<${name}${appendInlineStyle(attrs, bodyStyle)}>`;
    // Inner blocks keep their OWN surfaces, gradients, text and border colours so
    // data cards stay clearly visible — camouflage only makes the PAGE transparent.
    return tag;
  });
}

function normalizeInlineCamouflageStyle(style: string): string {
  return style
    .split(";")
    .map((declaration) => normalizeCamouflageDeclaration(declaration))
    .filter(Boolean)
    .join(";");
}

// Conditional group at-rules whose CONTENTS are nested style rules we still
// want to normalize (e.g. @media breakpoints). Other at-rules (@keyframes,
// @font-face, @page) are passed through verbatim — their bodies aren't plain
// style declarations and must not be touched.
const NESTED_AT_RULE = /^(media|supports|container)\b/i;

/**
 * Normalize the CSS inside a `<style>` block for camouflage (light → transparent
 * backgrounds, light text → host foreground). Brace-aware: it tracks nesting so
 * conditional group rules like `@media (...) { .x{...} }` are preserved and
 * their inner rules normalized recursively, instead of being mangled by a flat
 * regex. Malformed/partial CSS (mid-stream) is emitted as-is.
 */
function normalizeCamouflageCss(css: string): string {
  let out = "";
  let i = 0;
  const n = css.length;

  while (i < n) {
    const open = css.indexOf("{", i);
    if (open === -1) {
      out += css.slice(i);
      break;
    }

    // Walk to the brace that closes this block, respecting nesting.
    let depth = 1;
    let j = open + 1;
    for (; j < n && depth > 0; j++) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}") depth--;
    }
    // `j` now points just past the matching `}` (or end of string if partial).
    const close = depth === 0 ? j - 1 : n;
    const prelude = css.slice(i, open);
    const inner = css.slice(open + 1, close);
    const selector = prelude.trim();
    const atRule = selector.startsWith("@")
      ? selector.slice(1).match(/^[\w-]+/)?.[0] ?? ""
      : "";

    if (atRule && NESTED_AT_RULE.test(atRule)) {
      out += `${prelude}{${normalizeCamouflageCss(inner)}}`;
    } else if (atRule) {
      out += `${prelude}{${inner}}`;
    } else {
      const normalizedBody = inner
        .split(";")
        .map((declaration) =>
          normalizeCamouflageDeclaration(
            declaration,
            /\b(html|body)\b/i.test(selector),
          ),
        )
        .filter(Boolean)
        .join(";");
      out += normalizedBody ? `${selector}{${normalizedBody}}` : `${prelude}{${inner}}`;
    }

    i = close + 1;
  }

  return out;
}

function normalizeCamouflageDeclaration(
  declaration: string,
  forceTransparent = false,
): string {
  const trimmed = declaration.trim();
  if (!trimmed) return "";

  // Inner content (cards, sections, inline styles) is left untouched so its own
  // surfaces, gradients, text and border colours stay intact — camouflage only
  // makes the PAGE transparent. `forceTransparent` is set only for html/body.
  if (!forceTransparent) return trimmed;

  const match = trimmed.match(/^(-?[\w-]+)\s*:\s*([\s\S]+)$/);
  if (!match) return trimmed;

  const property = match[1]?.toLowerCase() ?? "";
  const value = match[2] ?? "";
  const important = /!important/i.test(value) ? " !important" : "";

  if (property === "background-image") return `background-image:none${important}`;
  if (property === "background" || property === "background-color") {
    return `${property}:transparent${important}`;
  }
  return trimmed;
}

export interface BuildSrcDocOptions {
  sanitize?: boolean;
  seamless?: boolean;
  /** Inject a postMessage auto-resize bridge for isolated script-capable frames. */
  resizeBridge?: boolean;
  /** Force the document + any single full-page wrapper transparent (camouflage). */
  camouflage?: boolean;
  /** Host theme injected as CSS variables + base color/font into the iframe. */
  theme?: ArtifactTheme;
  /** Add the design inspector (hidden review frames only; see `designProbe.ts`). Needs scripts. */
  inspect?: boolean;
  /** Inject the `nx-*` primitives kit when the HTML uses it. Default true. */
  primitives?: boolean;
  sanitizeOptions?: Pick<
    HtmlArtifactPreviewOptions,
    | "allowForms"
    | "allowScripts"
    | "allowInlineStyles"
    | "allowStyleTags"
    | "allowSvg"
    | "allowExternalFonts"
    | "allowVideoEmbeds"
    | "allowModuleImports"
  >;
}

/**
 * Defense-in-depth CSP for game frames. The sandbox (no `allow-same-origin`)
 * is the primary boundary; this `<meta>` additionally pins script/connect/worker
 * sources to the trusted ESM CDNs so a stray import can't reach an arbitrary
 * host. Asset hosts (img/media/font) stay open so games can use textures/audio.
 */
function buildModuleCspMeta(): string {
  const cdns = trustedModuleCdnOrigins();
  const directives = [
    "default-src 'none'",
    `script-src 'unsafe-inline' 'wasm-unsafe-eval' ${cdns} blob:`,
    "worker-src blob:",
    "child-src blob:",
    "style-src 'unsafe-inline' https://cdn.jsdelivr.net",
    "img-src * data: blob:",
    "media-src * data: blob:",
    "font-src * data:",
    `connect-src ${cdns} data: blob:`,
    "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
    "base-uri 'none'",
  ];
  return `<meta http-equiv="Content-Security-Policy" content="${directives.join("; ")}" />`;
}

/**
 * Produce the final `srcDoc` string for the preview iframe: sanitized (by
 * default), wrapped into a complete document if needed, with seamless base
 * styles and `<base target="_blank">` so any links open in a new tab.
 */
export function buildSrcDoc(
  rawHtml: string,
  options: BuildSrcDocOptions = {},
): string {
  const {
    sanitize = true,
    seamless = true,
    resizeBridge,
    camouflage = false,
    theme,
    primitives = true,
    inspect = false,
    sanitizeOptions,
  } = options;

  let html = protectDiagramSource(cleanArtifactHtml(rawHtml ?? ""));
  if (sanitize) {
    html = sanitizeHtml(html, sanitizeOptions).html;
  }
  // After sanitizing: icon SVG comes from the trusted registry, not from the model.
  html = resolveIcons(html);
  // Games own their viewport (full-height canvases); everything else is content-sized.
  const isGame = Boolean(sanitizeOptions?.allowModuleImports) && /<script\b[^>]*\btype\s*=\s*["']?importmap/i.test(html);
  if (!isGame) html = layoutGuard(html).html;
  if (camouflage) {
    html = normalizeCamouflageHtml(html);
  }

  const themeStyles = theme && !camouflage ? themeToCss(theme) : "";
  // Zero-specificity kit: injected only when an `nx-` class is present, so
  // artifacts that do not use it pay nothing.
  const kitActive = primitives && (usesMotion(html) || (camouflage && usesControls(html)));
  const pluginCss = kitActive ? getPluginCss() : "";
  const primitiveStyles = kitActive
    ? PRIMITIVES_STYLE_TAG + (/type\s*=\s*["']?range/i.test(html) && !ownsSlider(html) ? `<style data-nx-range>${RANGE_CSS}</style>${sanitizeOptions?.allowScripts ? `<script data-nx-range>${RANGE_RUNTIME}</script>` : ""}` : "") + MOTION_STYLE_TAG + (pluginCss ? `<style data-nx-plugins>${pluginCss}</style>` : "")
    : "";
  // The NX runtime is script, so it only ships where scripts are already allowed.
  const motionRuntime = kitActive && sanitizeOptions?.allowScripts && usesMotionRuntime(html) ? MOTION_RUNTIME_TAG : "";
  const needsResizeBridge =
    resizeBridge ??
    Boolean(
      sanitizeOptions?.allowScripts ||
        sanitizeOptions?.allowVideoEmbeds ||
        sanitizeOptions?.allowModuleImports,
    );
  // Only games (documents with a trusted importmap) get the strict module CSP —
  // a normal artifact must not be constrained by it. The importmap has already
  // survived sanitize at this point, so its presence reliably marks a game.
  const hasImportmap = /<script\b[^>]*\btype\s*=\s*["']?importmap/i.test(html);
  // A 3D scene loads Three.js (version-pinned, trusted CDN) as an ES module, so it gets the same strict CSP as a game.
  const needs3d = Boolean(sanitizeOptions?.allowScripts) && uses3D(html);
  const cspMeta =
    (sanitizeOptions?.allowModuleImports && hasImportmap) || needs3d ? buildModuleCspMeta() : "";
  // Formulas: typeset with KaTeX when scripts are on; otherwise the LaTeX source stays readable. A 3D scene with a `formula` gets it too.
  const wantsKatex = Boolean(sanitizeOptions?.allowScripts) && (usesFormula(html) || (needs3d && /formula/.test(html)));
  const formulaHead = wantsKatex ? `<style data-nx-math-css>${KATEX_CSS}</style>${buildKatexHead()}` : usesFormula(html) ? `<style data-nx-math-css>${KATEX_CSS}</style>` : "";
  const quizHead = usesQuiz(html) ? buildQuizHead() : "";
  // The UI catalogue (cards, tables, charts, flowcharts...): styles always, its runtime only where scripts are allowed.
  const uiKitHead = usesUiKit(html) ? buildUiKitHead(Boolean(sanitizeOptions?.allowScripts))
    : html.includes("nx-edge") ? `<style>${EDGE_FADE_CSS}</style>` : "";
  // Diagrams (UML, ER, flowcharts...): Mermaid, loaded only when a block is present; without scripts the source stays readable.
  const diagramHead = usesDiagram(html) ? (sanitizeOptions?.allowScripts ? buildDiagramHead() : buildDiagramStyles()) : "";
  const guardScript = sanitizeOptions?.allowScripts && !isGame ? GUARD_RUNTIME_TAG : "";
  // First script in the frame: the virtual clock and the probe must be in place before any generated code runs.
  const controlScript = sanitizeOptions?.allowScripts ? CONTROL_RUNTIME_TAG + (inspect ? DESIGN_PROBE_TAG : "") : "";
  // Content-sized documents: the html and body follow their content, never the frame (games own their viewport).
  const fitBase = !isGame && !(seamless && !camouflage) ? FIT_BASE : "";
  // Match the host's color scheme so Chromium/WebKit keep the iframe backdrop truly transparent instead of painting opaque white/black.
  const docScheme = themeScheme(theme);
  const schemeMeta = docScheme ? `<meta name="color-scheme" content="${docScheme}" />` : "";
  const injection = `${schemeMeta}${cspMeta}${controlScript}<base target="_blank" />${SCROLLBAR_CSS}${seamless && !camouflage ? SEAMLESS_BASE : ""}${fitBase}${themeStyles}${primitiveStyles}${guardScript}${motionRuntime}${needs3d ? build3dHead({ tsl: /"shader"|&quot;shader&quot;/.test(html) }) : ""}${formulaHead}${quizHead}${uiKitHead}${diagramHead}${needsResizeBridge ? RESIZE_BRIDGE_SCRIPT : ""}`;

  let doc: string;
  if (isFullDocument(html)) {
    doc = injectIntoHead(html, injection);
  } else {
    doc = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />${injection}</head><body>${html}</body></html>`;
  }

  return camouflage ? inlineCamouflageHtml(doc, theme) : doc;
}

/**
 * Resolve the sandbox attribute. An explicit `sandbox` wins, then still passes
 * through the safety filter. When scripts or trusted video embeds need script
 * execution, `allow-same-origin` is removed so generated code cannot run with
 * the host page's origin.
 */
export function resolveSandbox(options: {
  sandbox?: string;
  allowForms?: boolean;
  allowScripts?: boolean;
  allowVideoEmbeds?: boolean;
  allowModuleImports?: boolean;
}): string {
  const explicit = options.sandbox;
  if (explicit !== undefined) {
    return normalizeSandboxTokens(explicit.split(/\s+/)).join(" ");
  }
  const needsScripts =
    options.allowScripts || options.allowVideoEmbeds || options.allowModuleImports;
  if (options.allowForms === false && !needsScripts) return "";
  if (!needsScripts) return DEFAULT_SANDBOX;

  return normalizeSandboxTokens([
    options.allowForms === false ? "" : SANDBOX_TOKENS.FORMS,
    SANDBOX_TOKENS.POPUPS,
    SANDBOX_TOKENS.SCRIPTS,
  ]).join(" ");
}

function normalizeSandboxTokens(tokens: string[]): string[] {
  const filtered = tokens
    .filter(Boolean)
    .filter((token) => !FORBIDDEN_SANDBOX_TOKENS.includes(token as never));
  const unique = Array.from(new Set(filtered));
  if (!unique.includes(SANDBOX_TOKENS.SCRIPTS)) return unique;
  return unique.filter((token) => token !== SANDBOX_TOKENS.SAME_ORIGIN);
}
