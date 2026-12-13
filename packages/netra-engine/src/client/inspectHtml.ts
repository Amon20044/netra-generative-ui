"use client";

import { buildSrcDoc, resolveSandbox, type BuildSrcDocOptions } from "../iframe/iframeSrcDoc.js";
import { DEFAULT_PROBE_BUILD, probeHtml } from "./visualReview.js";
import type { Inspection, InspectIssue, InspectShot } from "./polishLoop.js";

export interface InspectOptions {
  build?: BuildSrcDocOptions;
  background?: string;
  /** The width the reader sees the visual at. Default 720. */
  width?: number;
  /** Also check a phone-sized frame. Default true. */
  phone?: boolean;
  /** Take pictures. Default true. */
  shots?: boolean;
  /** The reader asked about code or data formats, so code on screen is content. */
  code?: boolean;
  timeoutMs?: number;
}

/** The question is about code or data itself, so JSON or `undefined` on screen is content rather than a leak. */
export const asksForCode = (query: string): boolean => /\b(json|yaml|xml|api|code|coding|schema|payload|snippet|syntax|javascript|typescript|python|sql|regex|html|css|debug(?:ger)?|console|nan|undefined|infinity|infinite)\b/i.test(query);

interface Raw { id: string; issues?: InspectIssue[]; shots?: InspectShot[]; layout?: string; states?: number; text?: string; controls?: number; graphics?: number }

function open(html: string, width: number, exercise: boolean, o: InspectOptions): Promise<Raw | null> {
  return new Promise((resolve) => {
    const build: BuildSrcDocOptions = { ...(o.build ?? DEFAULT_PROBE_BUILD), inspect: true };
    const id = Math.random().toString(36).slice(2);
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.setAttribute("sandbox", resolveSandbox({ ...(build.sanitizeOptions ?? {}) }));
    // On screen so the browser does not throttle it, but invisible and inert.
    Object.assign(frame.style, { position: "fixed", left: "0", top: "0", width: `${width}px`, height: "900px", border: "0", opacity: "0", pointerEvents: "none", zIndex: "-1" });
    let done = false;
    const finish = (r: Raw | null) => {
      if (done) return;
      done = true;
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      frame.remove();
      resolve(r);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      const rep = (e.data as { nxInspection?: Raw } | null)?.nxInspection;
      if (rep?.id === id) finish(rep);
    };
    const timer = setTimeout(() => finish(null), o.timeoutMs ?? 25_000);
    window.addEventListener("message", onMessage);
    frame.addEventListener("load", () => {
      try {
        frame.contentWindow?.postMessage({ nxInspect: { id, bg: o.background ?? "rgb(33,33,33)", exercise, shots: o.shots !== false, code: o.code === true } }, "*");
      } catch { finish(null); }
    });
    frame.srcdoc = buildSrcDoc(html, build);
    document.body.appendChild(frame);
  });
}

const SHOT = /^data:image\/(?:png|jpeg);base64,/;
/** The inspector measures these better than the basic probe does. */
const COVERED = new Set(["horizontal-overflow", "low-contrast", "tiny-text", "clipped", "runtime-error"]);

/**
 * Open a visual in hidden sandboxed frames, the way the reader gets it: at its real width (using every control) and on a phone, plus the basic
 * probe for dead controls. Returns what was measured, the pictures, and a text map of the layout. `null` when it cannot be checked.
 */
export async function inspectHtml(html: string, options: InspectOptions = {}): Promise<Inspection | null> {
  if (typeof document === "undefined") return null;
  const width = Math.max(300, Math.min(1200, Math.round(options.width ?? 720)));
  const phone = options.phone !== false && width > 430;
  // A middle width catches layouts that break between phone and desktop (two columns squeezed before they stack).
  const middle = options.phone !== false && width > 620;
  const [main, small, mid, probe] = await Promise.all([
    open(html, width, true, options),
    phone ? open(html, 360, false, options) : Promise.resolve(null),
    middle ? open(html, 540, false, options) : Promise.resolve(null),
    probeHtml(html, { build: options.build, background: options.background, width, clicks: true }),
  ]);
  if (!main) return null;
  const issues: InspectIssue[] = [];
  const has = new Set<string>();
  const add = (i: InspectIssue) => {
    if (!i || typeof i.message !== "string" || !/^(error|warn|info)$/.test(i.severity) || issues.length >= 40) return;
    const key = `${i.rule}|${i.at ?? i.message}`;
    if (has.has(key)) return;
    has.add(key);
    issues.push({ rule: String(i.rule).slice(0, 40), severity: i.severity, message: i.message.slice(0, 300), ...(typeof i.at === "string" ? { at: i.at.slice(0, 160) } : {}), ...(Array.isArray(i.fix) && i.fix.length === 2 ? { fix: [String(i.fix[0]).slice(0, 200), String(i.fix[1]).slice(0, 240)] as [string, string] } : {}) });
  };
  for (const i of main.issues ?? []) add(i);
  for (const i of small?.issues ?? []) if (!/^(type-chaos|empty-start|debug-dump|unnamed-control|slider-no-value)$/.test(i.rule)) { if (!has.has(`${i.rule}|${i.at ?? i.message}`)) add({ ...i, message: `on a phone (360px wide): ${i.message}` }); }
  for (const i of mid?.issues ?? []) if (/^(horizontal-overflow|overlap|clipped|truncated|unit-wrap|label-gap|uneven-rhythm|misaligned-fields|misaligned-row|svg-text-cut|content-edge)$/.test(i.rule) && !has.has(`${i.rule}|${i.at ?? i.message}`)) add({ ...i, message: `on a small tablet (540px wide): ${i.message}` });
  for (const i of probe?.issues ?? []) if (!COVERED.has(i.rule)) add(i);
  const shots = [...(main.shots ?? []), ...(small?.shots ?? []).map((s) => ({ ...s, what: "on a phone (360px wide)" }))].filter((s) => s && typeof s.src === "string" && SHOT.test(s.src) && s.src.length < 900_000).slice(0, 3);
  return { issues, shots, layout: String(main.layout ?? "").slice(0, 7000), states: Number(main.states) || 0, text: String(main.text ?? ""), controls: Number(main.controls) || 0, graphics: Number(main.graphics) || 0 };
}
