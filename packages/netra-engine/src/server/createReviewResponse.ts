import { reviewSceneOnce, type SceneReviewInput } from "./sceneReview.js";
import { cleanShots, judgePair, polishOnce, type JudgeSide } from "./polishReview.js";
import type { GenerateText } from "../types/server.js";
import { runWithDeadline } from "../utils/deadline.js";
import { htmlRepairCandidate } from "../review/repairCandidate.js";
import { editableIds } from "../artifacts/htmlEdits.js";
import { sanitizeHtml } from "../sanitizer/sanitizeHtml.js";
import { REPAIR_SYSTEM } from "../review/review.js";
import { REVIEW_RULES, runReviewRules } from "../review/rules.js";

/** Observations from a real browser (the client's hidden frame), by rule id: what each means and how to fix it. */
const PROBE_GUIDANCE: Record<string, string> = {
  "runtime-error": "A script threw while running. Find the cause (an undefined variable, a missing element, a blocked API) and fix it; wrap risky code so the rest still works.",
  "horizontal-overflow": "Content is wider than the frame. Use max-width:100%, flex-wrap, grid with minmax(0,1fr), and no fixed pixel widths.",
  clipped: "Elements run past the frame edge. Let them wrap or shrink; use min-width:0 and overflow-wrap:anywhere.",
  "tiny-text": "Text under 11px is unreadable on phones. Use at least 12px for labels and 14px for body text.",
  "low-contrast": "Text is hard to read against its background. Use the theme's foreground colour on its surface (var(--nx-fg) on var(--nx-bg) or --nx-surface); never grey on grey.",
  "dead-control": "Some buttons, tabs or sliders do nothing when used. Wire every control: a click or input handler that visibly changes the page.",
  blank: "The page rendered nothing. Make sure the markup is in the body and the script runs after the elements exist.",
  static: "Nothing on the page moves. Add purposeful animation: entrances, a draw-in, a stepper, or movement that explains.",
  "layout-gap": "Content is spread out with big empty gaps. Remove justify-content:space-between and stretched heights (height:100%, flex:1 on spacers); use align-content:start / align-items:start on the grid or column and a fixed gap of 12-16px, so items sit together at the top.",
  "uneven-columns": "Two columns side by side have very different heights. Balance them: move a block from the tall column to the short one, put the short column's content in a card that fits it (align-self:start), or stack the columns on one line each when the content is uneven by nature.",
};

export interface ReviewRequestBody {
  html: string;
  issues?: Array<{ rule?: string; severity?: string; message?: string }>;
  query?: string;
  /** 1 = first repair. The model is told earlier rounds happened. */
  iteration?: number;
  /** How many rounds the client will run (so the model knows where it is). Default 3. */
  maxIterations?: number;
}

export interface ReviewResponseOptions {
  generateText: GenerateText;
  /** A model that can see, for the blind before/after comparison. Default: `generateText`. Return an empty string when it cannot see. */
  judgeText?: GenerateText;
  sanitize: Parameters<typeof sanitizeHtml>[1];
  /** Name of the reviewing model, echoed to the client so a different model can judge. */
  critic?: string;
  /** Cap on the HTML accepted (characters). Default 60,000. */
  maxHtml?: number;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
}

const bad = (message: string, status = 400): Response => Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * The endpoint behind the client's visual review loop. The browser renders a visual in a hidden frame, finds problems a person would notice
 * (errors, overflow, dead buttons, unreadable text, nothing moving), and posts them here with the HTML. This returns a corrected version;
 * the client re-checks it and repeats (v1, v2, v3) until it is clean, keeping the best version.
 */
export async function createReviewResponse(body: unknown, options: ReviewResponseOptions): Promise<Response> {
  // A 3D scene: the builder fixes it in place with patches (the tester's browser findings come with it).
  if (body && typeof body === "object" && (body as { scene?: unknown }).scene !== undefined) {
    const s = body as { scene: unknown; sceneId?: string; query?: string; issues?: SceneReviewInput["issues"]; iteration?: number; maxIterations?: number; views?: unknown };
    let size = 0;
    try { size = JSON.stringify(s.scene).length; } catch { return bad("Send the scene as JSON."); }
    if (size > 200_000) return bad("That scene is too large to review.", 413);
    try {
      const r = await runWithDeadline((signal) => reviewSceneOnce(s, options.generateText, signal), options.timeoutMs ?? 45_000, "Review", options.abortSignal);
      return Response.json(r, { headers: { "Cache-Control": "no-store" } });
    } catch {
      return bad("The scene review was interrupted or timed out.", 504);
    }
  }
  // The blind before/after comparison of the 2D enhancement loop.
  const pair = (body as { judge?: { before?: JudgeSide; after?: JudgeSide }; query?: string } | null)?.judge;
  if (pair !== undefined) {
    if (!pair || !cleanShots(pair.before?.shots).length || !cleanShots(pair.after?.shots).length) return bad("Send pictures of both versions.");
    try {
      const r = await judgePair({ query: String((body as { query?: string }).query ?? ""), before: pair.before!, after: pair.after! }, { generateText: options.judgeText ?? options.generateText, timeoutMs: Math.min(options.timeoutMs ?? 45_000, 45_000), abortSignal: options.abortSignal });
      return r ? Response.json(r, { headers: { "Cache-Control": "no-store" } }) : bad("The judge gave no verdict.", 502);
    } catch {
      return bad("The judge could not be reached.", 504);
    }
  }
  const b = body as (ReviewRequestBody & { polish?: { shots?: unknown; layout?: unknown; transcript?: unknown; uncommitted?: unknown } }) | null;
  if (!b || typeof b.html !== "string" || !b.html.trim()) return bad("Send the visual's html.");
  const max = options.maxHtml ?? 60_000;
  if (b.html.length > max) return bad("That visual is too large to review.", 413);
  const issues = (Array.isArray(b.issues) ? b.issues : []).slice(0, 24).filter((i) => i && i.severity !== "info" && typeof i.message === "string");
  const staticFindings = runReviewRules({ query: String(b.query ?? ""), allowScripts: options.sanitize?.allowScripts ?? false, targets: [{ artifactId: "x", title: "", html: b.html }] }).filter((f) => f.severity !== "info");
  if (b.polish && typeof b.polish === "object") {
    const extra = staticFindings.filter((f) => !issues.some((i) => i.rule === f.rule));
    try {
      const r = await polishOnce({ html: b.html, query: String(b.query ?? ""), issues: [...issues, ...extra], shots: b.polish.shots, layout: typeof b.polish.layout === "string" ? b.polish.layout : "", pass: Math.max(1, Math.round(Number(b.iteration) || 1)), rounds: Math.max(1, Math.min(12, Math.round(Number(b.maxIterations) || 6))), transcript: Array.isArray(b.polish.transcript) ? b.polish.transcript.filter((x): x is string => typeof x === "string") : [], uncommitted: b.polish.uncommitted === true }, { generateText: options.generateText, sanitize: options.sanitize, timeoutMs: options.timeoutMs ?? 75_000, abortSignal: options.abortSignal });
      return Response.json({ ...r, ...(options.critic ? { critic: options.critic } : {}) }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return options.abortSignal?.aborted || (error instanceof Error && error.message.startsWith("Review timed out")) ? bad("The review was interrupted or timed out.", 504) : bad("The reviewer failed.", 502);
    }
  }
  if (!issues.length && !staticFindings.length) return Response.json({ html: b.html, changed: false }, { headers: { "Cache-Control": "no-store" } });

  const rounds = Math.max(1, Math.min(8, Math.round(Number(b.maxIterations) || 3)));
  const iteration = Math.max(1, Math.min(rounds, Math.round(Number(b.iteration) || 1)));
  const lines = [
    ...issues.map((i) => `- [${i.severity === "error" ? "error" : "warn"}] ${String(i.rule ?? "issue")}: ${String(i.message).slice(0, 220)}`),
    ...staticFindings.filter((f) => !issues.some((i) => i.rule === f.rule)).map((f) => `- [${f.severity}] ${f.rule}: ${f.message}`),
  ];
  const guidance = [...new Set([...issues.map((i) => String(i.rule)), ...staticFindings.map((f) => f.rule)])]
    .map((r) => PROBE_GUIDANCE[r] ?? REVIEW_RULES.find((x) => x.id === r)?.guidance)
    .filter(Boolean)
    .map((g) => `- ${g}`);
  const ids = editableIds(b.html, 40);
  const prompt = `User request: ${String(b.query ?? "").slice(0, 600)}\n\nThis is review round ${iteration} of ${rounds}${iteration > 1 ? ": earlier fixes did not remove every problem, so be thorough this time" : ""}. A real browser rendered the visual and found:\n${lines.join("\n")}\n\nHow to fix:\n${guidance.join("\n")}\n\nHOW TO ANSWER: fix it IN PLACE with exact edits, so everything that already works stays exactly as it is. Reply with <edits>[...]</edits> holding a JSON array of edits: {"find":"exact text copied from the HTML","replace":"new text"} (unique; "all":true for every occurrence), or element edits by id: {"op":"replace"|"inner","id":"...","html":"..."}, {"op":"text","id":"...","text":"..."}, {"op":"insert","id":"...","where":"before|after|start|end","html":"..."}, {"op":"remove","id":"..."}, {"op":"attr","id":"...","name":"...","value":"..."}.${ids.length ? ` Element ids: ${ids.join(", ")}.` : ""} Only when the visual is broken beyond small edits, reply with the complete corrected HTML instead.\n\nHTML:\n${b.html}`;

  try {
    const text = await runWithDeadline((signal) => options.generateText({ system: REPAIR_SYSTEM, prompt, temperature: 0.25, abortSignal: signal }), options.timeoutMs ?? 45_000, "Review", options.abortSignal);
    if (text.trim() === "REMOVE" && staticFindings.some((f) => REVIEW_RULES.some((r) => r.id === f.rule && r.removeIfUnfixable)))
      return Response.json({ remove: true, changed: false }, { headers: { "Cache-Control": "no-store" } });
    const candidate = htmlRepairCandidate(b.html, text, options.sanitize);
    return Response.json({ ...candidate, changed: candidate.html !== b.html, reason: lines[0]?.slice(2, 160) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (options.abortSignal?.aborted || (error instanceof Error && error.message.startsWith("Review timed out"))) return bad("The review was interrupted or timed out.", 504);
    return bad("The reviewer failed.", 502);
  }
}
