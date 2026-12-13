/**
 * Deterministic layout guard: string-level fixes for the handful of patterns that
 * cause clipping, overlap and overflow in an auto-sized, embedded visual. It runs on
 * every paint (a few regexes, microseconds), so "the model wrote position:fixed" or
 * "height:100vh" never reaches the iframe. The runtime guard in `NX` handles what only
 * measuring can see (see `guard()` in styles/motion.ts).
 *
 * Fixes:
 *  - position:fixed | sticky        -> relative   (fixed escapes the auto-sized frame and overlaps the chat)
 *  - height / min-height in vh-ish  -> auto / removed (the frame is content-sized: vh feedback-loops or collapses)
 *  - 100vw                          -> 100%       (vw ignores the frame width and scrollbars)
 *  - width:Npx with N > 480         -> + max-width:100% (a fixed wide box clips on phones)
 *  - negative margins on the page edge are left alone (they are usually deliberate)
 */

export interface LayoutGuardResult {
  html: string;
  /** Short names of the fixes that fired, for diagnostics and tests. */
  fixes: string[];
}

const VH = "(?:vh|dvh|svh|lvh)";

function fixDeclarations(css: string, fixes: Set<string>): string {
  let out = css;
  out = out.replace(/position\s*:\s*(?:fixed|sticky)/gi, () => {
    fixes.add("position");
    return "position:relative";
  });
  // Lookbehind (not a captured delimiter) so back-to-back declarations are all fixed in one pass: that is what keeps the guard idempotent.
  out = out.replace(new RegExp(`(?<![\\w-])min-height\\s*:\\s*\\d+(?:\\.\\d+)?${VH}\\s*(?:!important)?\\s*;?`, "gi"), () => {
    fixes.add("vh");
    return "";
  });
  out = out.replace(new RegExp(`(?<![\\w-])(max-)?height\\s*:\\s*\\d+(?:\\.\\d+)?${VH}\\s*(?:!important)?`, "gi"), (_m, max?: string) => {
    fixes.add("vh");
    return max ? "max-height:none" : "height:auto";
  });
  out = out.replace(/(\d+(?:\.\d+)?)vw\b/gi, (m, n: string) => {
    if (Number(n) === 100) {
      fixes.add("vw");
      return "100%";
    }
    return m;
  });
  return out;
}

/** Append `max-width:100%` to wide fixed widths that do not already bound themselves. */
function boundWidth(style: string, fixes: Set<string>): string {
  if (/max-width\s*:/i.test(style)) return style;
  const m = /(?:^|[;\s])width\s*:\s*(\d{3,4})px/i.exec(style);
  if (!m || Number(m[1]) <= 480) return style;
  fixes.add("width");
  return `${style.replace(/;?\s*$/, "")};max-width:100%`;
}

/** Fix inline styles and `<style>` blocks. Pure string work; safe on partial HTML. */
export function layoutGuard(html: string): LayoutGuardResult {
  if (!html) return { html, fixes: [] };
  const fixes = new Set<string>();
  let out = html.replace(/(\sstyle\s*=\s*)(["'])([\s\S]*?)\2/gi, (_m, lead: string, quote: string, css: string) => {
    return `${lead}${quote}${boundWidth(fixDeclarations(css, fixes), fixes)}${quote}`;
  });
  out = out.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_m, open: string, css: string, close: string) => {
    return `${open}${fixDeclarations(css, fixes)}${close}`;
  });
  return { html: out, fixes: [...fixes] };
}
