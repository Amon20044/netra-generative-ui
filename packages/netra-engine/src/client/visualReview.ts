"use client";

import { isPlausibleRewrite } from "../artifacts/htmlEdits.js";
import { buildSrcDoc, resolveSandbox, type BuildSrcDocOptions } from "../iframe/iframeSrcDoc.js";

export interface ProbeIssue {
  rule: string;
  severity: "error" | "warn" | "info";
  message: string;
}

export interface ProbeReport {
  issues: ProbeIssue[];
  metrics: { controls: number; dead: number; animated: boolean; textLength: number; errors: number; ms: number; views?: Array<{ scene: number; view: string; coverage: number; cropped: boolean }> };
  /** Small PNG data URLs of a 3D scene from several sides (iso, front, side, top), when asked for: feed them to a vision model, or show them. */
  thumbs?: string[];
}

export interface ProbeOptions {
  /** How the host builds the frame's document (theme, sanitize options). Match the visible card for a faithful probe. */
  build?: BuildSrcDocOptions;
  /** The page background behind a transparent visual, as a CSS colour (used for contrast). */
  background?: string;
  /** Click every control (up to 8) to find the ones that do nothing. Default true. */
  clicks?: boolean;
  /** Also return small screenshots of any 3D scene (six views). */
  thumbs?: boolean;
  /** Exercise 3D interactions for real: explode, animation / timeline motion, narrated steps. */
  interact3d?: boolean;
  /** Frame width in px. Default 720 (a phone-to-laptop middle). */
  width?: number;
  timeoutMs?: number;
}

export const DEFAULT_PROBE_BUILD: BuildSrcDocOptions = {
  camouflage: true,
  sanitizeOptions: { allowForms: true, allowScripts: true, allowInlineStyles: true, allowStyleTags: true, allowSvg: true, allowExternalFonts: true, allowVideoEmbeds: false, allowModuleImports: false },
};

/** Weighted severity: errors dominate; used to compare versions. */
export function scoreIssues(issues: ProbeIssue[]): number {
  return issues.reduce((n, i) => n + (i.severity === "error" ? 10 : i.severity === "warn" ? 3 : 0), 0);
}

/**
 * The reviewer's browser: renders the visual in a hidden, sandboxed frame (same document, same sandbox as the visible card), lets it run,
 * clicks its controls, and reports what a person would notice. Resolves `null` when the frame cannot be probed (SSR, timeout).
 */
export function probeHtml(html: string, options: ProbeOptions = {}): Promise<ProbeReport | null> {
  if (typeof document === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const build = options.build ?? DEFAULT_PROBE_BUILD;
    const id = Math.random().toString(36).slice(2);
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.setAttribute("sandbox", resolveSandbox({ ...(build.sanitizeOptions ?? {}) }));
    // Technically on screen (so the browser does not throttle it) but invisible and inert.
    Object.assign(frame.style, { position: "fixed", left: "0", top: "0", width: `${options.width ?? 720}px`, height: "600px", border: "0", opacity: "0", pointerEvents: "none", zIndex: "-1" });
    let done = false;
    const finish = (r: ProbeReport | null) => {
      if (done) return;
      done = true;
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      frame.remove();
      resolve(r);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      const rep = (e.data as { nxReport?: { id?: string; issues?: ProbeIssue[]; metrics?: ProbeReport["metrics"]; thumbs?: string[] } } | null)?.nxReport;
      if (!rep || rep.id !== id) return;
      finish({ issues: Array.isArray(rep.issues) ? rep.issues : [], metrics: rep.metrics ?? { controls: 0, dead: 0, animated: false, textLength: 0, errors: 0, ms: 0 }, ...(Array.isArray(rep.thumbs) && rep.thumbs.length ? { thumbs: rep.thumbs.filter((t) => typeof t === "string" && /^data:image\/(png|jpeg);base64,/.test(t)).slice(0, 7) } : {}) });
    };
    const timer = setTimeout(() => finish(null), options.timeoutMs ?? 22_000);
    window.addEventListener("message", onMessage);
    frame.addEventListener("load", () => {
      try {
        frame.contentWindow?.postMessage({ nxProbe: { id, clicks: options.clicks !== false, bg: options.background ?? "rgb(33,33,33)", settle: 700, thumbs: options.thumbs === true, interact3d: options.interact3d === true, wait3d: 15000 } }, "*");
      } catch {
        finish(null);
      }
    });
    frame.srcdoc = buildSrcDoc(html, build);
    document.body.appendChild(frame);
  });
}

export interface ReviewLoopDeps {
  /** Render and check a version (the hidden browser). `null` = could not be checked. */
  probe: (html: string) => Promise<ProbeReport | null>;
  /** Ask for a corrected version given what was found. `null` = no answer (offline, rate limited, nothing changed). */
  repair: (args: { html: string; issues: ProbeIssue[]; iteration: number }) => Promise<{ html: string; reason?: string } | null>;
  /** A better version exists: show it now. */
  onBetter?: (v: { version: number; html: string; reason?: string; score: number }) => void;
  /** Progress, for a status line. */
  onState?: (s: { version: number; state: "checking" | "fixing"; issues: ProbeIssue[] }) => void;
}

export interface ReviewLoopResult {
  state: "clean" | "improved" | "kept" | "unchecked";
  version: number;
  html: string;
  score: number;
  issues: ProbeIssue[];
  thumbs?: string[];
  /** Every version tried, in order, with its score. */
  versions: Array<{ version: number; score: number }>;
}

/** Hard ceiling on repair rounds, even while errors remain (a broken visual keeps being repaired up to here). */
export const MAX_REPAIR_ROUNDS = 12;

export { isPlausibleRewrite };

const hasErrors = (issues: ProbeIssue[]) => issues.some((x) => x.severity === "error");

/**
 * The self-check loop, as a pure function: probe v1; while problems remain (up to `maxIterations` more rounds), ask for a repair, probe it,
 * and keep the BEST version seen (a worse or implausible rewrite is discarded, never shown). While the best version still has an ERROR (a
 * script that throws, a blank or failed render), the loop keeps repairing past `maxIterations`, up to MAX_REPAIR_ROUNDS: a broken visual is
 * never left broken while the reviewer can still fix it. Stops at a clean version, or when repairs stop coming. Never throws.
 */
export async function runReviewLoop(html: string, deps: ReviewLoopDeps, options: { maxIterations?: number } = {}): Promise<ReviewLoopResult> {
  const rounds = Math.max(0, Math.min(8, options.maxIterations ?? 3));
  let current = html;
  deps.onState?.({ version: 1, state: "checking", issues: [] });
  let report: ProbeReport | null = null;
  try {
    report = await deps.probe(current);
  } catch {
    report = null;
  }
  if (!report) return { state: "unchecked", version: 1, html, score: 0, issues: [], versions: [] };
  const versions = [{ version: 1, score: scoreIssues(report.issues) }];
  let best = { html, score: versions[0]!.score, version: 1, issues: report.issues, thumbs: report.thumbs };
  if (best.score === 0) return { state: "clean", ...best, issues: [], versions };
  let misses = 0;
  for (let i = 1; best.score > 0 && (i <= rounds || (hasErrors(best.issues) && i <= MAX_REPAIR_ROUNDS)); i++) {
    deps.onState?.({ version: i + 1, state: "fixing", issues: report.issues });
    let fix: { html: string; reason?: string } | null = null;
    try {
      fix = await deps.repair({ html: current, issues: report.issues, iteration: i });
    } catch {
      fix = null;
    }
    // No repair, an unchanged one, or one that is not a visual any more: give the reviewer another go only while errors remain.
    if (!fix || !fix.html || fix.html === current || !isPlausibleRewrite(html, fix.html)) {
      if (++misses >= 2 || !hasErrors(best.issues)) break;
      continue;
    }
    let probed: ProbeReport | null = null;
    try {
      probed = await deps.probe(fix.html);
    } catch {
      probed = null;
    }
    if (!probed) break;
    misses = 0;
    const score = scoreIssues(probed.issues);
    versions.push({ version: i + 1, score });
    if (score < best.score) {
      current = fix.html;
      report = probed;
      best = { html: fix.html, score, version: i + 1, issues: probed.issues, thumbs: probed.thumbs ?? best.thumbs };
      deps.onBetter?.({ version: i + 1, html: fix.html, reason: fix.reason, score });
    } else if (!hasErrors(best.issues)) break; // a round that did not help ends the loop (only errors earn more tries)
  }
  return { state: best.version > 1 ? "improved" : "kept", ...best, versions };
}
