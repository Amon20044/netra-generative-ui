import type { GenerateText } from "../types/server.js";
import { runWithDeadline } from "../utils/deadline.js";
import { repairJson } from "../utils/repairJson.js";
import { UI_BRANCH_IDS } from "../uikit/tree.js";
import { REFUSALS, type Medium, type Refusal } from "./graph.js";
import type { Planner, ResponsePlan } from "./plan.js";

const SYSTEM = `You are the director of a teaching assistant. Decide how ONE answer should be staged. Reply with ONLY a JSON object, no prose:
{"medium":"text|ui|3d|chart|quiz","animate":true|false,"interactive":true|false,"narrate":true|false,"kit":["navigation"|"forms"|"overlays"|"chat"|"agent"|"display"],"declined":[${REFUSALS.map((r) => `"${r}"`).join("|")}],"why":"short reason"}
Rules:
- 3d: the subject is a physical object, machine, organism, organ, place, molecule or a mathematical surface/physics setup that a learner benefits from rotating, taking apart or running (rocket, engine, cell, brain, planet, pendulum, loss landscape).
- ui: metabolic and biochemical pathways and cycles (Krebs, Calvin), signalling, economics, history and software are animated diagrams, not 3D. Also processes, algorithms, comparisons, timelines, how-tos, concepts, numbers, plans, interfaces: use generative UI (components, steppers, flows).
- chart: the question is about numbers over time, shares or rankings.
- quiz: the user wants to be tested.
- text: greetings, thanks, one-line facts, opinions, writing tasks, code-only requests, or when the user refused visuals.
- animate: true if motion helps understanding (processes, algorithms, physics, change over time).
- interactive: true if the user benefits from doing something (steps, sliders, tabs, reveal, quiz).
- narrate: true only when the user asks to be walked through / explained something sequential.
- declined: what the user said they do NOT want, in whatever language they wrote, in this message or earlier ones still in force (a later request for it lifts it): visuals, 3d, animation, narration (walkthroughs), followUps (suggested next questions), quiz, research (web lookups). [] when nothing was declined.
- kit: the extra component branches the answer needs beyond the core (stats, charts, live calculators, flowcharts, tables, steps, tabs). navigation = settings rows, menus, breadcrumbs; forms = sign-in, codes, choices, switches; overlays = dialogs, sheets; chat = message bubbles, composer; agent = tool calls, reasoning, sources, terminals, tests, file trees, errors; display = timelines, progress, FAQs, carousels, calendars, QR. Usually [] or one.
Prefer the simplest medium that teaches best. Never choose 3d for software algorithms or abstract concepts.`;

const MEDIA: Medium[] = ["text", "ui", "3d", "chart", "quiz"];

/** Parse a model's classification defensively. Returns undefined when it is unusable. */
export function parseDirection(text: string): { medium: Medium; animate?: boolean; interactive?: boolean; narrate?: boolean; kit?: string[]; declined?: Refusal[]; why?: string } | undefined {
  const parsed = repairJson<Record<string, unknown>>(text, { expect: "object" });
  if (!parsed.ok || !parsed.value) return undefined;
  try {
    const o = parsed.value;
    const medium = MEDIA.find((m) => m === String(o.medium).toLowerCase());
    if (!medium) return undefined;
    const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);
    const kit = Array.isArray(o.kit) ? o.kit.map((k) => String(k).toLowerCase()).filter((k) => UI_BRANCH_IDS.includes(k) && k !== "core").slice(0, 3) : undefined;
    const declined = Array.isArray(o.declined) ? REFUSALS.filter((r) => (o.declined as unknown[]).some((d) => String(d).toLowerCase() === r.toLowerCase())) : undefined;
    return { medium, animate: bool(o.animate), interactive: bool(o.interactive), narrate: bool(o.narrate), ...(kit?.length ? { kit } : {}), ...(declined ? { declined } : {}), why: typeof o.why === "string" ? o.why.slice(0, 120) : undefined };
  } catch {
    return undefined;
  }
}

/**
 * A model-backed second opinion for questions the rules only recognised as "a question".
 * It returns a partial plan with what the user declined (read in any language); `resolvePlan` applies the vetoes to that reading.
 * Failures, junk and timeouts return `{}` (the rules stand).
 */
export function createModelPlanner(generateText: GenerateText, options: { timeoutMs?: number } = {}): Planner {
  const timeoutMs = options.timeoutMs ?? 4000;
  return async (context) => {
    try {
      const text = await runWithDeadline(
        (signal) => generateText({ system: SYSTEM, prompt: `${context.history?.length ? `Earlier user messages, oldest first: ${context.history.slice(-4).map((h) => JSON.stringify(h.slice(0, 300))).join(" | ")}\n` : ""}User message: ${context.query.slice(0, 600)}`, temperature: 0, abortSignal: signal }),
        timeoutMs, "planner", context.signal,
      );
      const d = parseDirection(String(text));
      if (!d) return {};
      const features: Partial<ResponsePlan["features"]> = {};
      if (d.medium === "text") features.visual = "none";
      if (d.medium === "3d") { features.scene3d = true; features.visual = "animated"; features.interactive = true; }
      if (d.medium === "chart") { features.charts = true; features.visual = "animated"; }
      if (d.medium === "quiz") { features.quiz = true; features.interactive = true; features.visual = "static"; }
      if (d.medium === "ui") { features.scene3d = false; features.visual = d.animate === false ? "static" : "animated"; }
      if (d.animate === false) features.motion = "none";
      else if (d.animate) features.motion = "subtle";
      if (d.interactive !== undefined) features.interactive = d.interactive;
      if (d.narrate !== undefined) features.narrate = d.narrate;
      return { features, source: "model", reason: d.why, ...(d.kit?.length ? { ui: d.kit } : {}), ...(d.declined ? { declined: d.declined } : {}) };
    } catch {
      return {};
    }
  };
}
