import { event } from "../stream/events.js";
import type { Emit } from "../core/lifecycle.js";
import type { GenerateText, GenerateTextStream } from "../types/server.js";
import type { ResponsePlan } from "../planner/plan.js";
import { sanitizeHtml } from "../sanitizer/sanitizeHtml.js";
import { runWithDeadline } from "../utils/deadline.js";
import { htmlRepairCandidate } from "./repairCandidate.js";
import { REVIEW_RULES, runReviewRules, type ReviewContext, type ReviewFinding, type ReviewRule, type ReviewTarget } from "./rules.js";

export interface ReviewOptions {
  /** Ask a model to repair what the rules found (one short call per broken visual). Default true. */
  llm?: boolean;
  /** Deadline for each repair call. Default 25 s. */
  timeoutMs?: number;
  /** At most this many visuals are repaired per answer. Default 2. */
  maxRepairs?: number;
  /** Replace the rule list (add your own, or remove some). */
  rules?: ReviewRule[];
  /** Apply the rules' own deterministic fixes (no model). Default true; false leaves only model repair and removal. */
  deterministic?: boolean;
  /** Delete a visual that is empty or broken beyond repair, instead of showing it broken. Default true. */
  remove?: boolean;
}

export interface ReviewInput {
  emit: Emit;
  plan?: ResponsePlan;
  query: string;
  allowScripts: boolean;
  targets: ReviewTarget[];
  sanitize: Parameters<typeof sanitizeHtml>[1];
  generateText?: GenerateText;
  generateTextStream?: GenerateTextStream;
  abortSignal?: AbortSignal;
  options?: ReviewOptions;
}

export interface ReviewOutcome {
  findings: ReviewFinding[];
  fixed: number;
  removed: number;
  by: "rules" | "model";
}

export const REPAIR_SYSTEM = `You are a meticulous QA engineer and front-end developer reviewing one generated HTML visual before a learner sees it.
You get the user's request, the visual's HTML, and the problems an automated review found. Repair the visual in place, preserving existing content and controls.
Rules:
- Prefer exact edits in <edits>[{"find":"unique original text","replace":"corrected text"}]</edits>. When necessary return the complete corrected HTML fragment.
- Keep the design, colours, copy and layout; change only what is needed. Keep it responsive (no fixed widths wider than 100%).
- The sandbox has NO network, NO localStorage/sessionStorage/cookies and NO alert/confirm/prompt. Keep state in variables; embed any data.
- Every control must work: wire each button/slider/input with addEventListener in a <script> at the end; every id the script looks up must exist.
- Interactive and animated means real: a stepper, tabs, a toggle, sliders, hover or reveal, entrance animations (CSS @keyframes) with prefers-reduced-motion respected.
- If the visual cannot be saved, reply with exactly: REMOVE`;

const trimHtml = (html: string, max = 14_000): string => (html.length <= max ? html : `${html.slice(0, max)}\n<!-- truncated -->`);

async function collect(stream: AsyncIterable<string>, signal: AbortSignal): Promise<string> {
  let out = "";
  for await (const chunk of stream) {
    out += chunk;
    if (signal.aborted) break;
  }
  return out;
}

async function askModel(input: ReviewInput, prompt: string, timeoutMs: number): Promise<string | null> {
  try {
    return await runWithDeadline(async (signal) => {
      if (input.generateText) return input.generateText({ system: REPAIR_SYSTEM, prompt, temperature: 0.2, abortSignal: signal });
      if (!input.generateTextStream) return null;
      const stream = await input.generateTextStream({ system: REPAIR_SYSTEM, messages: [{ role: "user", content: prompt }], temperature: 0.2, abortSignal: signal });
      return collect(stream, signal);
    }, timeoutMs, "Review", input.abortSignal);
  } catch {
    return null;
  }
}

const score = (findings: ReviewFinding[]): number => findings.reduce((n, f) => n + (f.severity === "error" ? 10 : f.severity === "warn" ? 3 : 0), 0);

/**
 * The harness. After the answer is written, every visual is checked against the rules. Problems that have a deterministic fix are fixed;
 * the rest go to a model for a rewrite; a rewrite is accepted only if it scores strictly better, and a visual that is broken beyond repair is removed.
 * Corrections stream as `artifact_replace`, deletions as `artifact_remove`, and the verdict as `review`. Never throws, never makes an answer worse.
 */
export async function reviewArtifacts(input: ReviewInput): Promise<ReviewOutcome> {
  const rules = input.options?.rules ?? REVIEW_RULES;
  const ctx = (targets: ReviewTarget[]): ReviewContext => ({ plan: input.plan, query: input.query, allowScripts: input.allowScripts, targets });
  const targets = input.targets.map((t) => ({ ...t }));
  const revisions = new Map<string, number>();
  let fixed = 0;
  let removed = 0;
  let by: ReviewOutcome["by"] = "rules";
  const resolved: ReviewFinding[] = [];

  let findings = runReviewRules(ctx(targets), rules);
  if (!findings.length) return { findings: [], fixed: 0, removed: 0, by };

  const replace = (t: ReviewTarget, html: string, reason: string) => {
    t.html = html;
    const rev = (revisions.get(t.artifactId) ?? 0) + 1;
    revisions.set(t.artifactId, rev);
    input.emit(event.artifactReplace(t.artifactId, html, reason, rev, t.template ? { template: t.template, data: t.data } : undefined));
    fixed++;
  };

  // 1. Deterministic fixes.
  for (const f of input.options?.deterministic === false ? [] : findings) {
    const rule = rules.find((r) => r.id === f.rule);
    const t = targets.find((x) => x.artifactId === f.artifactId);
    if (!rule?.fix || !t) continue;
    let next: string | null = null;
    try {
      next = rule.fix(t, ctx(targets));
    } catch {
      next = null;
    }
    if (!next) continue;
    const clean = sanitizeHtml(next, input.sanitize).html;
    const current = runReviewRules(ctx(targets), rules).filter((g) => g.artifactId === t.artifactId);
    const candidate = targets.map((x) => x === t ? { ...x, html: clean } : x);
    if (clean !== t.html && score(runReviewRules(ctx(candidate), rules).filter((g) => g.artifactId === t.artifactId)) < score(current)) {
      replace(t, clean, f.message);
      resolved.push(f);
    }
  }
  findings = runReviewRules(ctx(targets), rules);

  // 2. Model repairs for what is left: broken first, then the least valuable, a couple at most.
  const llm = input.options?.llm !== false && (input.generateText || input.generateTextStream);
  if (llm) {
    const bad = targets
      // Only the host or its template renderer owns component markup.
      .filter((t) => !t.template)
      .map((t) => ({ t, list: findings.filter((f) => f.artifactId === t.artifactId && f.severity !== "info") }))
      .filter((x) => x.list.length > 0)
      .sort((a, b) => score(b.list) - score(a.list))
      .slice(0, input.options?.maxRepairs ?? 2);
    if (bad.length) input.emit(event.stage("review", "Checking the visuals for errors and fixing them", "start", `${bad.length} to repair`));
    const results = await Promise.all(
      bad.map(async ({ t, list }) => {
        if (input.abortSignal?.aborted) return null;
        const prompt = `User request: ${input.query.slice(0, 600)}\n\nProblems found:\n${list.map((f) => `- [${f.severity}] ${f.rule}: ${f.message}`).join("\n")}\n\nRules to satisfy:\n${list
          .map((f) => `- ${rules.find((r) => r.id === f.rule)?.guidance ?? ""}`)
          .join("\n")}\n\nHTML:\n${trimHtml(t.html)}`;
        const reply = await askModel(input, prompt, input.options?.timeoutMs ?? 25_000);
        return { t, list, reply };
      }),
    );
    for (const r of results) {
      if (!r || !r.reply) continue;
      const text = r.reply.trim();
      if (text === "REMOVE") continue; // only a deterministic removal rule may discard a visual
      const { html: clean } = htmlRepairCandidate(r.t.html, text, input.sanitize);
      if (clean === r.t.html) continue;
      const before = runReviewRules(ctx(targets), rules);
      const candidate = targets.map((x) => x === r.t ? { ...x, html: clean } : x);
      const after = runReviewRules(ctx(candidate), rules);
      const fixedHere = r.list.filter((f) => !after.some((g) => g.artifactId === f.artifactId && g.rule === f.rule));
      const newError = after.some((f) => f.severity === "error" && !before.some((g) => g.artifactId === f.artifactId && g.rule === f.rule));
      if (fixedHere.length && !newError && score(after) < score(before)) {
        replace(r.t, clean, fixedHere.map((f) => f.message).join("; "));
        resolved.push(...fixedHere);
        by = "model";
      }
    }
    findings = runReviewRules(ctx(targets), rules);
    if (bad.length) input.emit(event.stage("review", "Checked the visuals", "done", `${fixed} fixed, ${removed} removed`));
  }

  // 3. Anything an unfixable empty visual left behind is deleted rather than shown broken.
  for (const f of input.options?.remove === false ? [] : findings) {
    const rule = rules.find((r) => r.id === f.rule);
    const t = targets.find((x) => x.artifactId === f.artifactId);
    if (rule?.removeIfUnfixable && f.severity === "error" && t) {
      input.emit(event.artifactRemove(t.artifactId, f.message));
      targets.splice(targets.indexOf(t), 1);
      removed++;
    }
  }
  findings = runReviewRules(ctx(targets), rules);

  const all = [...resolved.map((f) => ({ ...f, severity: "info" as const, message: `fixed: ${f.message}` })), ...findings];
  input.emit(event.review(all.slice(0, 12), fixed, removed, by));
  return { findings: all, fixed, removed, by };
}
