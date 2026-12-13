import { isPlausibleRewrite } from "../artifacts/htmlEdits.js";

/** One thing the inspector measured. `fix` = [selector, CSS declarations] when CSS alone should cure it. */
export interface InspectIssue {
  rule: string;
  severity: "error" | "warn" | "info";
  message: string;
  at?: string;
  fix?: [string, string];
}

export interface InspectShot {
  /** "as it opens (557px wide)", "after using its controls", "on a phone (360px wide)". */
  what: string;
  /** JPEG data URL, drawn from inside the sandboxed frame. */
  src: string;
}

export interface Inspection {
  issues: InspectIssue[];
  shots: InspectShot[];
  /** What is where, in words (for models that cannot see). */
  layout: string;
  /** How many control states were exercised. */
  states: number;
  text: string;
  controls: number;
  graphics: number;
}

/** One turn of the design agent. */
export interface CriticReply {
  /** The working copy after this turn's edits; absent when nothing changed. */
  html?: string;
  /** Back to the last kept version. */
  revert?: boolean;
  /** The agent is finished: proud of it, or out of ideas. */
  done?: { verdict: "ship" | "stuck"; note?: string };
  /** The agent's 0-100 for the version it looked at. */
  score?: number;
  defects?: string[];
  /** What it says it is doing. */
  say?: string;
  /** What each tool did: "edit 12-14: -3 +5". */
  did?: string[];
  failed?: string[];
  sighted?: boolean;
  /** Which model reviewed (so a different one can judge). */
  critic?: string;
  tokens?: number;
}

export interface JudgeReply {
  winner: "before" | "after" | "tie";
  reason?: string;
  tokens?: number;
}

/** What one pass did, in order. Shown to the reader and written to the benchmark log. */
export interface PolishPass {
  pass: number;
  by: "auto" | "agent";
  /** What the agent said it was doing, and what its tools did. */
  say?: string;
  did?: string[];
  critic?: string;
  accepted: boolean;
  /** Why it was kept or thrown away, in plain words. */
  reason: string;
  issuesBefore: number;
  issuesAfter: number | null;
  scoreBefore: number;
  scoreAfter: number | null;
  /** The critic's 0-100 for the version going in. */
  rating?: number;
  judged?: JudgeReply["winner"];
  defects?: string[];
  ms: number;
  tokens?: number;
}

export interface PolishDeps {
  /** Render, exercise, measure and photograph a version. `null` = the browser could not check it. */
  inspect: (html: string) => Promise<Inspection | null>;
  /** One agent turn on the working copy. `null` = no answer (offline, rate limited). `refused` = candidates refused so far in a row. */
  improve: (args: { html: string; inspection: Inspection; pass: number; rounds: number; transcript: string[]; uncommitted: boolean; refused: number }) => Promise<CriticReply | null>;
  /** A blind side-by-side. `null` = no judge available; then only measured improvements are accepted. */
  judge?: (args: { before: Inspection; after: Inspection; critic?: string }) => Promise<JudgeReply | null>;
  onBetter?: (v: { version: number; html: string; reason: string; score: number }) => void;
  onState?: (s: { version: number; state: "checking" | "fixing" | "judging"; pass: number; issues: InspectIssue[]; passes: PolishPass[] }) => void;
  cancelled?: () => boolean;
}

export interface PolishResult {
  state: "clean" | "improved" | "kept" | "unchecked";
  version: number;
  html: string;
  score: number;
  issues: InspectIssue[];
  passes: PolishPass[];
  /** The critic's last 0-100. */
  rating?: number;
}

/** Errors dominate: one broken state outweighs three cosmetic notes. */
export const scoreInspection = (issues: Array<{ severity: string }>): number => issues.reduce((n, i) => n + (i.severity === "error" ? 10 : i.severity === "warn" ? 3 : 0), 0);
const errorsIn = (issues: InspectIssue[]): number => issues.filter((i) => i.severity === "error").length;
const real = (issues: InspectIssue[]): InspectIssue[] => issues.filter((i) => i.severity !== "info");

const words = (t: string): Set<string> => new Set((t.toLowerCase().match(/\p{L}{3,}/gu) ?? []).slice(0, 600));

/** Did a version throw away what the visual says or does? A problem is never "fixed" by deleting the thing that had it. */
export function lostContent(before: Inspection, after: Inspection): string | null {
  const dump = before.issues.some((i) => i.rule === "debug-dump");
  const a = words(before.text), b = words(after.text);
  if (a.size >= 8) {
    let kept = 0;
    for (const w of a) if (b.has(w)) kept++;
    const share = kept / a.size;
    if (share < (dump ? 0.4 : 0.6)) return `it dropped ${Math.round((1 - share) * 100)}% of the words on screen`;
  }
  if (before.controls >= 2 && after.controls < before.controls * 0.6) return `it removed controls (${before.controls} to ${after.controls})`;
  if (before.graphics >= 1 && after.graphics < Math.ceil(before.graphics * 0.5)) return "it removed the drawing";
  return null;
}

const digits = (n: string): string => n.replace(/[^\d]/g, "");
const factsIn = (html: string): string => html.replace(/<style\b[\s\S]*?<\/style>/gi, " ").replace(/\s(?:d|points|viewBox|transform|x\d?|y\d?|cx|cy|r|width|height|style|class|id)\s*=\s*(?:"[^"]*"|'[^']*')/gi, " ");

/**
 * Figures the reader can see that are written in the source (820 km/h, 4,160 km) are facts from the answer: a redesign must still contain them.
 * Computed values and small layout numbers are not held to this.
 */
export function changedFacts(beforeHtml: string, afterHtml: string, before: Inspection): string | null {
  const seen = new Set((before.text.match(/\d[\d,.]*\d/g) ?? []).map(digits).filter((d) => d.length >= 3));
  const numbersOf = (html: string) => new Set((factsIn(html).match(/\d[\d,._]*\d/g) ?? []).map(digits));
  const a = numbersOf(beforeHtml), b = numbersOf(afterHtml);
  const gone = [...seen].filter((d) => a.has(d) && !b.has(d));
  return gone.length ? `it changed figures the answer states (${gone.slice(0, 4).join(", ")})` : null;
}

/** CSS-only cures, as one style block appended to the visual. Empty when there are none. */
export function autoFixCss(issues: InspectIssue[]): string {
  const rules = new Map<string, string>();
  for (const i of issues) {
    if (!i.fix) continue;
    const [sel, decl] = i.fix;
    if (!sel || /[{}<]/.test(sel) || /[{}<]|url\(|expression/i.test(decl)) continue;
    rules.set(sel, [rules.get(sel), ...decl.split(";").map((d) => d.trim()).filter(Boolean).map((d) => `${d}!important`)].filter(Boolean).join(";"));
  }
  return [...rules].map(([s, d]) => `${s}{${d}}`).join("\n");
}

const withCss = (html: string, css: string): string => `${html.replace(/\s*<style data-nx-fix>[\s\S]*?<\/style>\s*$/, (m) => m)}\n<style data-nx-fix>${css}</style>`;

/** Hard ceiling on agent turns, even while errors remain. */
export const MAX_POLISH_PASSES = 12;

/**
 * The 2D enhancement loop: a multi-turn agent with a MEASURED gate (edit, run, look, fix, like a coding agent with a test suite).
 *  0. Inspect v1: real width and phone width, every control state, pictures.
 *  1. Free pass: apply the CSS cures the inspector already knows (no model call). Kept only if the re-inspection is strictly better.
 *  2. Agent turns on a WORKING COPY: the agent sees the pictures, the measurements and the numbered source and edits by line. The result is rendered,
 *     exercised and measured before anyone sees it, then compared blind with the kept version. It is KEPT (and shown) only when it is (a) not broken or
 *     gutted, (b) measurably no worse, and (c) preferred by the judge, or strictly better by measurement when there is no judge.
 *  3. If not kept, the agent is told exactly why and may fix its working copy forward; after two failed tests in a row it starts again from the kept version.
 *  4. It ends when the agent says ship, turns run out, three candidates in a row are refused, or the reader changes the visual. Never throws.
 */
export async function runPolishLoop(html: string, deps: PolishDeps, options: { maxPasses?: number } = {}): Promise<PolishResult> {
  const rounds = Math.max(0, Math.min(MAX_POLISH_PASSES, options.maxPasses ?? 6));
  const passes: PolishPass[] = [];
  const safe = async <T>(f: () => Promise<T | null>): Promise<T | null> => { try { return await f(); } catch { return null; } };
  const stopNow = () => deps.cancelled?.() === true;
  deps.onState?.({ version: 1, state: "checking", pass: 0, issues: [], passes });
  const first = await safe(() => deps.inspect(html));
  if (!first) return { state: "unchecked", version: 1, html, score: 0, issues: [], passes };
  let best = { html, inspection: first, score: scoreInspection(first.issues), version: 1 };
  let rating: number | undefined;
  const keep = (next: string, inspection: Inspection, reason: string) => {
    best = { html: next, inspection, score: scoreInspection(inspection.issues), version: best.version + 1 };
    deps.onBetter?.({ version: best.version, html: next, reason, score: best.score });
  };

  // 1. the free pass
  const css = autoFixCss(best.inspection.issues);
  if (css && !stopNow()) {
    const t = Date.now(), from = best;
    deps.onState?.({ version: best.version + 1, state: "fixing", pass: 1, issues: real(best.inspection.issues), passes });
    const helps = (x: Inspection | null): boolean => Boolean(x && scoreInspection(x.issues) < from.score && errorsIn(x.issues) <= errorsIn(from.inspection.issues) && !lostContent(from.inspection, x));
    let candidate = withCss(best.html, css);
    let seen = await safe(() => deps.inspect(candidate));
    if (seen && !helps(seen)) {
      // some cure hurt: keep only the cures whose problem really went away, once
      const left = new Set(seen.issues.map((i) => i.rule + (i.at ?? "")));
      const good = autoFixCss(from.inspection.issues.filter((i) => i.fix && !left.has(i.rule + (i.at ?? ""))));
      if (good && good !== css) { candidate = withCss(from.html, good); seen = await safe(() => deps.inspect(candidate)); }
    }
    const ok = helps(seen);
    const gone = seen ? real(from.inspection.issues).length - real(seen.issues).length : 0;
    passes.push({ pass: 1, by: "auto", accepted: ok, reason: ok ? `measured layout fixes: ${gone} problem${gone === 1 ? "" : "s"} gone` : "the automatic fixes did not measure better", issuesBefore: real(from.inspection.issues).length, issuesAfter: seen ? real(seen.issues).length : null, scoreBefore: from.score, scoreAfter: seen ? scoreInspection(seen.issues) : null, ms: Date.now() - t });
    if (ok) keep(candidate, seen!, "measured layout fixes");
  }

  // 2. the agent
  let work: { html: string; inspection: Inspection } = best;
  const transcript: string[] = [];
  let refused = 0, dirty = 0;
  const list = (x: Inspection, n = 4) => real(x.issues).slice(0, n).map((i) => `${i.rule}: ${i.message}`).join(" | ").slice(0, 300) || "nothing measurable";
  for (let i = 1; !stopNow() && (i <= rounds || (rounds > 0 && errorsIn(best.inspection.issues) > 0 && i <= MAX_POLISH_PASSES)); i++) {
    const t = Date.now(), from = best, base = work, n = passes.length + 1;
    deps.onState?.({ version: best.version + 1, state: "fixing", pass: n, issues: real(work.inspection.issues), passes });
    const reply = await safe(() => deps.improve({ html: base.html, inspection: base.inspection, pass: i, rounds, transcript: transcript.slice(-8), uncommitted: base !== from, refused }));
    const info = { pass: n, by: "agent" as const, issuesBefore: real(from.inspection.issues).length, scoreBefore: from.score, ...(reply?.score !== undefined ? { rating: reply.score } : {}), ...(reply?.defects?.length ? { defects: reply.defects } : {}), ...(reply?.say ? { say: reply.say } : {}), ...(reply?.did?.length ? { did: reply.did } : {}), ...(reply?.critic ? { critic: reply.critic } : {}) };
    const log = (accepted: boolean, reason: string, extra: Partial<PolishPass> = {}) => passes.push({ ...info, accepted, reason, issuesAfter: null, scoreAfter: null, ms: Date.now() - t, ...(reply?.tokens ? { tokens: reply.tokens } : {}), ...extra });
    const did = reply?.did?.length ? ` (${reply.did.join(", ").slice(0, 160)})` : "";
    if (!reply) { log(false, "the reviewer could not be reached"); break; }
    if (reply.score !== undefined) rating = reply.score;
    const same = !reply.html || reply.html === base.html;
    if (same && reply.revert) { work = from; dirty = 0; transcript.push(`Turn ${i}: you reverted to the kept version.`); log(false, "went back to the last kept version"); if (++refused >= 3) break; continue; }
    if (same && reply.done) {
      log(false, reply.done.verdict === "ship" ? "looked again and found nothing worth changing" : `stopped: ${reply.done.note ?? "no further improvement found"}`, { issuesAfter: info.issuesBefore, scoreAfter: from.score });
      break;
    }
    let why: string, extra: Partial<PolishPass> = {}, next: { html: string; inspection: Inspection } | null = null;
    if (same) why = reply.failed?.length ? `the edits did not apply (${reply.failed[0]!.slice(0, 160)})` : "nothing was changed";
    else if (!isPlausibleRewrite(from.html, reply.html!)) why = "the result was not the visual any more";
    else {
      deps.onState?.({ version: best.version + 1, state: "judging", pass: n, issues: real(work.inspection.issues), passes });
      const seen = await safe(() => deps.inspect(reply.html!));
      if (!seen) why = "the new version could not be opened in a browser";
      else {
        const after = scoreInspection(seen.issues), e0 = errorsIn(from.inspection.issues), e1 = errorsIn(seen.issues);
        extra = { issuesAfter: real(seen.issues).length, scoreAfter: after };
        const fresh = real(seen.issues).filter((x) => !from.inspection.issues.some((y) => y.rule === x.rule)).map((x) => `${x.rule}: ${x.message}`);
        const lost = lostContent(first, seen) ?? lostContent(from.inspection, seen) ?? changedFacts(html, reply.html!, first);
        if (e1 > e0) { why = `it broke something: ${seen.issues.find((x) => x.severity === "error")?.message.slice(0, 160)}`; next = { html: reply.html!, inspection: seen }; }
        else if (lost) why = lost;
        else if (after > from.score) { why = `it measured worse (${from.score} to ${after}): ${fresh.slice(0, 3).join(" | ").slice(0, 260) || list(seen)}`; next = { html: reply.html!, inspection: seen }; }
        else {
          const strictly = after < from.score;
          const verdict = e1 < e0 || !deps.judge ? null : await safe(() => deps.judge!({ before: from.inspection, after: seen, ...(reply.critic ? { critic: reply.critic } : {}) }));
          const tokens = (reply.tokens ?? 0) + (verdict?.tokens ?? 0);
          extra = { ...extra, ...(verdict ? { judged: verdict.winner } : {}), ...(tokens ? { tokens } : {}) };
          if (verdict ? verdict.winner === "after" || (verdict.winner === "tie" && strictly) : strictly) {
            const reason = reply.say ?? reply.defects?.[0] ?? "reviewed and improved";
            log(true, reason, extra);
            keep(reply.html!, seen, reason);
            work = best;
            refused = 0; dirty = 0;
            transcript.push(`Turn ${i}${did}: TESTED and KEPT as v${best.version}${verdict ? " (preferred side by side)" : ""}. Measured: ${list(seen)}.${reply.failed?.length ? ` Not applied: ${reply.failed[0]!.slice(0, 120)}` : ""}`);
            if (reply.done?.verdict === "ship" && real(seen.issues).length === 0) break;
            continue;
          }
          why = verdict ? `side by side, the kept version was ${verdict.winner === "before" ? "better" : "just as good"}${verdict.reason ? `: ${verdict.reason.slice(0, 180)}` : ""}` : "it did not measure better";
          next = { html: reply.html!, inspection: seen };
        }
      }
    }
    refused++;
    log(false, why, extra);
    transcript.push(`Turn ${i}${did}: NOT kept, because ${why}.`);
    if (next && ++dirty < 2) work = next;
    else { if (work !== best || next) transcript.push("The working copy was reset to the kept version. Try a different, smaller change."); work = best; dirty = 0; }
    if (refused >= (errorsIn(best.inspection.issues) > 0 ? 5 : 3)) break;
  }
  const issues = real(best.inspection.issues);
  return { state: best.version > 1 ? "improved" : issues.length ? "kept" : "clean", version: best.version, html: best.html, score: best.score, issues, passes, ...(rating !== undefined ? { rating } : {}) };
}
