/**
 * Formula rendering. A formula is a LaTeX string in a `data-nx-math` attribute; the
 * iframe loads KaTeX (pinned, trusted CDN) and typesets it. Without scripts the
 * LaTeX source stays visible, so a formula is never blank. KaTeX is chosen for speed
 * and bundle size; swap the version with `configureKatex`.
 */
import { isTrustedModuleUrl } from "../constants/trustedCdnHosts.js";

export const KATEX_VERSION = "0.16.22";
let version = KATEX_VERSION;
let cdn = "https://cdn.jsdelivr.net/npm";

export function configureKatex(options: { version?: string; cdn?: string }): void {
  const v = options.version ?? version, c = (options.cdn ?? cdn).replace(/\/$/, "");
  if (/^\d+\.\d+\.\d+$/.test(v) && isTrustedModuleUrl(`${c}/katex@${v}/dist/katex.min.js`)) { version = v; cdn = c; }
}

/** True when the HTML has at least one formula placeholder. */
export function usesFormula(html: string): boolean {
  return html.includes("data-nx-math");
}

/** Tidy and bound a LaTeX string from an untrusted source. Returns "" if nothing usable. */
export function cleanLatex(input: unknown, max = 400): string {
  return String(input ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/^\s*(\$\$|\$|\\\[|\\\()\s*/, "")
    .replace(/\s*(\$\$|\$|\\\]|\\\))\s*$/, "")
    .trim()
    .slice(0, max);
}

const RENDER = `(function(){function run(){if(!window.katex)return false;var n=document.querySelectorAll("[data-nx-math]:not([data-nx-done])");for(var i=0;i<n.length;i++){var e=n[i];try{katex.render(e.getAttribute("data-nx-math"),e,{displayMode:e.getAttribute("data-display")==="1",throwOnError:false,strict:"ignore",trust:false,output:"htmlAndMathml"});e.setAttribute("data-nx-done","1")}catch(x){}}return true}
var tries=0;(function wait(){if(!run()&&tries++<80)setTimeout(wait,100)})();
try{new MutationObserver(function(){run()}).observe(document.documentElement,{childList:true,subtree:true})}catch(x){}
window.NXMath={render:run}})();`;

/** `<head>` additions: KaTeX stylesheet + script and the tiny renderer. */
export function buildKatexHead(): string {
  const base = `${cdn}/katex@${version}/dist`;
  return `<link rel="stylesheet" href="${base}/katex.min.css" data-nx-katex-css><script defer src="${base}/katex.min.js" data-nx-katex></script><script data-nx-math-render>${RENDER}</script>`;
}

export const KATEX_CSS = `:where(.nx-math){font-size:1.15em;line-height:1.3;overflow-x:auto;overflow-y:hidden;max-width:100%;padding:2px 0}
:where(.nx-math:not([data-nx-done])){font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9em;color:var(--nx-muted,#a1a1b3);white-space:pre-wrap}
:where(.nx-math[data-display="1"]){text-align:center;font-size:1.5em;padding:var(--nx-s3,12px) 0}
:where(.nx-math .katex-display){margin:0}
:where(.nx-formula-card .nx-math[data-display="1"]){background:color-mix(in srgb,var(--nx-primary,#d97757) 10%,transparent);border-radius:calc(var(--nx-radius,16px)*.7);padding:var(--nx-s5,24px) var(--nx-s4,16px)}
:where(.nx3d-formula){position:absolute;left:var(--nx-s3,12px);top:var(--nx-s3,12px);max-width:calc(100% - 2*var(--nx-s3,12px));z-index:var(--nx-z-overlay,10);padding:var(--nx-s2,8px) var(--nx-s3,12px);border-radius:calc(var(--nx-radius,16px)*.6);background:color-mix(in srgb,var(--nx-bg,#0b0b12) 70%,transparent);border:1px solid var(--nx-border,rgba(255,255,255,.14));backdrop-filter:blur(8px);pointer-events:none;overflow:hidden;opacity:0;transition:opacity .35s}
:where(.nx3d-formula.nx3d-on){opacity:1}`;
