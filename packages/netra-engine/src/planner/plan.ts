/**
 * The director: decides, BEFORE the model writes anything, how a flow answer is
 * staged. It evaluates the decision graph (see `graph.ts`) and turns the resulting
 * feature flags into (1) a plan the client can show and (2) a direction paragraph
 * plus a gated prompt for the model, so a feature the director did not enable is not
 * even described to the model.
 *
 * The default planner is deterministic and synchronous (microseconds, no tokens).
 * A host may pass `planner` to back it with a model. When the model answers, it
 * decides: its medium and features stand, and what it reports the user declined
 * (`declined`, read in any language) is the refusal the vetoes apply. The English
 * keyword reading of the message is only the offline fallback, used when there is
 * no planner or it gives no answer. Host preferences and capabilities always apply.
 */
import { pickUiBranches } from "../uikit/tree.js";
import {
  decide,
  enforcePlanPolicy,
  readSignals,
  refusalSignals,
  type Refusal,
  type Signals,
  type Medium,
  OFF,
  type FeatureFlags,
  type PlanContext,
  type PlanIntent,
  type PlanMotion,
  type PlanVisual,
} from "./graph.js";

export type { Medium } from "./graph.js";
export type { FeatureFlags, PlanContext, PlanIntent, PlanMotion, PlanVisual, UserPreferences } from "./graph.js";
export {
  decide,
  readSignals,
  refusalSignals,
  REFUSALS,
  DECISION_RULES,
  decisionGraphMermaid,
  decisionRulesMarkdown,
  type Tri,
  type Rule,
  type Signals,
  type Decision,
  type Refusal,
} from "./graph.js";

export type PlanDensity = "compact" | "comfortable" | "spacious";

/**
 * The thinking level an answer needs, read from the director's plan (the fast judge decided the plan first, so this is the second
 * level of a two-level decision). Most answers start instantly; maths, algorithms and long multi-part questions earn reasoning time,
 * and building a 3D model gets a little.
 */
export function effortForPlan(plan: Pick<ResponsePlan, "intent" | "medium" | "visual"> | undefined, query = "", task: "compose" | "model3d" = "compose"): "instant" | "low" | "medium" | "high" {
  if (!plan) return "instant";
  const long = query.length > 700 || (query.match(/\?/g)?.length ?? 0) >= 3;
  if (task === "model3d") return long ? "medium" : "low";
  if (plan.intent === "math" || plan.intent === "algorithm") return long ? "high" : "medium";
  if (/\b(prove|derive|step[- ]by[- ]step|debug|optimi[sz]e|trade-?offs?|why does|calculate|estimate)\b/i.test(query)) return "low";
  if (long) return "low";
  return "instant";
}

export interface ResponsePlan {
  /** What the answer is mainly made of: plain text, generative UI, a 3D scene, an animated chart, or a quiz. */
  medium: Medium;
  confidence: "high" | "low";
  intent: PlanIntent;
  /** `none` = plain Markdown. Explanations are never `none` unless the user said so. */
  visual: PlanVisual;
  /** How the visual moves. `step-through` = a player with controls. */
  motion: PlanMotion;
  density: PlanDensity;
  /** Prefer designing a component once and reusing it with data. */
  reuse: boolean;
  /** How many visuals the answer should carry (0-3). */
  count: number;
  /** Every optional capability, switched on or off for this answer. */
  features: FeatureFlags;
  /** The recommended form, in one phrase the model can follow. */
  form: string;
  /** Extra UI catalogue branches the writer should see in full (core is always there): navigation, forms, agent... */
  ui?: string[];
  reason: string;
  /** Ids of the decision rules that fired, in order. */
  trace: string[];
  source: "rules" | "model" | "host";
}

export type PlannerProposal = Omit<Partial<ResponsePlan>, "features"> & {
  features?: Partial<FeatureFlags>;
  /** What the user declined for this answer (said in this message or still in force from earlier ones), as the model read it. */
  declined?: Refusal[];
};
export type Planner = (context: PlanContext) => PlannerProposal | Promise<PlannerProposal>;

const FORMS: Record<PlanIntent, string> = {
  chat: "plain conversational Markdown, no visual",
  algorithm: "an animated step-through (NX.player with NX.array or inline SVG) showing every comparison, swap or pointer move, plus a one-line complexity note in the prose",
  process: "an animated flow: the pipeline component or inline SVG nodes and arrows with a packet travelling the path (nx-travel) or a highlight stepping through, controllable so the reader can pause and step",
  math: "an animated, labelled figure that changes as a parameter changes (NX.tween or NX.player), with the formula in the prose",
  compare: "a side-by-side comparison of the options (the compare component or nx-grid-2 cards) with staggered entrance, key differences highlighted",
  data: "an animated chart from the NX data primitives: NX.line for a trend, NX.barChart to compare, NX.donut for shares, NX.race for ranking over time, NX.odometer for a headline number; or stat-grid / table for plain figures",
  timeline: "a timeline whose milestones reveal in sequence (the timeline component)",
  howto: "numbered steps as cards that reveal one by one (the steps component), each with a one-line action",
  concept: "one clear diagram or labelled illustration of the idea with a gentle entrance animation",
  ui: "the requested interface, designed as a polished component",
  model3d: "a 3D scene (use=\"scene3d\") of the thing, with labelled parts and a few narrated steps",
};

function densityFor(intent: PlanIntent, turns: number): PlanDensity {
  if (intent === "algorithm" || intent === "data") return "comfortable";
  if (intent === "ui" || intent === "timeline") return "spacious";
  return turns > 6 ? "compact" : "comfortable";
}

function formFor(features: FeatureFlags, intent: PlanIntent): string {
  if (features.visual === "none") return FORMS.chat;
  if (features.quiz && features.scene3d) return "a 3D explainer followed by a short interactive quiz about what the viewer observed";
  if (features.quiz) return 'a live quiz (use="quiz") with immediate feedback and a reviewable result';
  if (features.motion === "none") return features.scene3d ? "a static, labelled 3D scene the reader can rotate" : "a static figure with the steps or values visible together";
  if (features.narrate) return features.scene3d
    ? "a playable 3D scene with narrated steps that focus on each part"
    : "a narrated walkthrough the reader plays (NX.story), with the current step highlighted";
  if (features.scene3d) return FORMS.model3d;
  return FORMS[intent === "model3d" ? "concept" : intent];
}

/** The deterministic default director: runs the decision graph. `read` replaces signals a model planner supplied (its refusals). */
export function planByRules(context: PlanContext, read?: Partial<Signals>): ResponsePlan {
  const { features, intent, signals, trace, medium, confidence } = decide(context, read);
  const none = features.visual === "none";
  return {
    medium,
    confidence,
    intent: none ? "chat" : intent,
    visual: features.visual,
    motion: features.motion,
    density: densityFor(intent, context.turns),
    reuse: features.components,
    count: none ? 0 : (features.scene3d && features.quiz) || intent === "compare" || intent === "howto" ? 2 : 1,
    features,
    form: formFor(features, intent),
    ui: none ? [] : pickUiBranches(context.query ?? ""),
    reason: none
      ? signals.greeting || signals.empty
        ? "greeting or acknowledgement"
        : signals.optOutVisual || context.preferences?.visuals === "off"
          ? "the user does not want visuals"
          : "short, conversational message"
      : `${intent} question${features.narrate ? ", narrated" : features.motion === "step-through" ? ", animated step-through" : features.visual === "animated" ? ", animated" : ", static visual"}`,
    trace,
    source: "rules",
  };
}

/** Run the host planner (if any), then complete the result with rules. Never throws. */
export async function resolvePlan(context: PlanContext, planner?: Planner): Promise<ResponsePlan> {
  const fallback = planByRules(context);
  // Only an empty message or a host that turned visuals off skips the planner; a refusal in the text is the planner's to read.
  if (!planner || readSignals(context).empty || context.preferences?.visuals === "off" || context.signal?.aborted) return fallback;
  try {
    const custom = await planner(context);
    if (!custom || Object.keys(custom).length === 0) return fallback;
    // The model read the message: its refusals replace the keyword reading, and the rules fill only what it left unsaid.
    const read = refusalSignals(custom.declined);
    const rules = planByRules(context, read);
    const proposal = { ...rules.features, ...custom.features };
    if (custom.visual) proposal.visual = custom.visual;
    if (custom.motion) proposal.motion = custom.motion;
    // The host's "always": a plain answer the model did not call conversation, to a user who did not decline visuals, gets the visual
    if (context.visuals === "always" && proposal.visual === "none" && custom.intent !== "chat" && rules.visual !== "none") {
      proposal.visual = rules.visual;
      proposal.motion = rules.motion;
    }
    const features = proposal.visual === "none" ? { ...OFF } : enforcePlanPolicy(context, proposal, read);
    const mergedMedium: Medium = features.visual === "none" ? "text" : features.quiz ? "quiz" : features.scene3d ? "3d" : features.charts ? "chart" : "ui";
    return {
      ...rules,
      ...custom,
      medium: mergedMedium,
      confidence: "high" as const,
      features,
      visual: features.visual,
      motion: features.motion,
      reuse: custom.reuse ?? features.components,
      count: features.visual === "none" ? 0 : Math.max(1, Math.min(3, Math.round(Number.isFinite(custom.count) ? custom.count! : rules.count))),
      form: features.visual === "none" ? FORMS.chat : custom.form ?? formFor(features, custom.intent ?? rules.intent),
      ui: [...new Set([...(rules.ui ?? []), ...(custom.ui ?? [])])],
      reason: custom.reason ?? (features.visual === "none" && custom.declined?.includes("visuals") ? "the user does not want visuals" : rules.reason),
      source: custom.source ?? "host",
      trace: [...rules.trace, ...(custom.declined?.length ? [`declined:${custom.declined.join(",")}`] : []), custom.source === "model" ? "model-planner" : "host-planner"],
    };
  } catch {
    return fallback;
  }
}

/** A plan that enables nothing (plain Markdown). */
export const PLAIN_PLAN: ResponsePlan = {
  medium: "text",
  confidence: "high",
  intent: "chat",
  visual: "none",
  motion: "none",
  density: "comfortable",
  reuse: false,
  count: 0,
  features: { ...OFF },
  form: FORMS.chat,
  reason: "plain",
  trace: [],
  source: "rules",
};

/** The direction paragraph appended to the system prompt for this answer. */
export function planToDirection(plan: ResponsePlan): string {
  const f = plan.features;
  if (plan.visual === "none") {
    return `DIRECTION FOR THIS ANSWER (decided by the director): ${plan.reason || "conversational"}. Reply in plain Markdown with no <netra-ui> block, no animation and no follow-up chips.`;
  }
  const motion = plan.motion === "none" ? "NO animation. Keep the visual still, including its initial view. Omit playback, transitions and moving parts." : f.scene3d
    ? f.narrate
      ? "The main visual MUST be a 3D scene block <netra-ui ... use=\"scene3d\"> with narrated steps (see 3D SCENES), not hand-drawn HTML or SVG: the reader presses play, the camera flies to each part and the text is read word by word. Do not use NX.story as well."
      : "The main visual MUST be a 3D scene block <netra-ui ... use=\"scene3d\"> (see 3D SCENES), not hand-drawn HTML or SVG; the reader can drag, zoom and pan it. Add steps only if it genuinely helps."
    : f.narrate
    ? "Animation is REQUIRED as a narrated playback: use NX.story (see NARRATED PLAYBACK). The reader presses play; do not autoplay."
    : plan.motion === "step-through"
      ? "Animation is REQUIRED and must be controllable (NX.player with play/pause/step)."
      : plan.motion === "subtle"
        ? "Give it a short, tasteful entrance animation (nx-rise-in / nx-stagger / nx-draw); no controls needed."
        : "NO animation: the director turned motion off. Static visuals only; no NX.player, no entrance animations, no moving scenes.";
  const on: string[] = [];
  const off: string[] = [];
  const flag = (enabled: boolean, label: string) => (enabled ? on : off).push(label);
  flag(f.quiz, "a live quiz (use=\"quiz\")");
  flag(f.scene3d, "3D scenes (use=\"scene3d\")");
  flag(f.narrate && !f.scene3d, "narrated playback (NX.story)");
  flag(f.charts, "animated charts (NX.line / barChart / donut / race / odometer)");
  flag(f.scenes, "scene backgrounds (nx-sunrise, nx-aurora, ...)");
  flag(f.interactive, "interaction (tabs, toggles, copy, ask)");
  flag(f.followUps, "follow-up chips at the end");
  const contract: Record<Medium, string> = {
    text: "",
    ui: "MEDIUM: generative UI. Choose a component or a custom figure that explains the idea.",
    chart: "MEDIUM: a chart. Label the axes, units and series.",
    quiz: "MEDIUM: a live quiz. Every question is answerable, graded instantly, and the result is reviewable.",
    "3d": 'MEDIUM: a 3D scene (use="scene3d") with labelled parts and built-in rotation and zoom.',
  };
  return `DIRECTION FOR THIS ANSWER (decided by the director, follow it exactly):
${contract[plan.medium] ? `- ${contract[plan.medium]}\n` : ""}- Intent: ${plan.intent}. Include ${plan.count} visual${plan.count === 1 ? "" : "s"}: ${plan.form}.
- ${motion}
- Density: ${plan.density} (${plan.density === "compact" ? "tight rhythm, small gaps" : plan.density === "spacious" ? "generous whitespace, larger gaps" : "balanced rhythm"}). Use the spacing scale from the SPACING rules, nothing off-grid.
- Enabled for this answer: ${on.length ? on.join("; ") : "none of the extras"}.
- NOT enabled, so do not use: ${off.length ? off.join("; ") : "nothing is excluded"}. The user may not want them here.
- The explanation must live in BOTH places: the Markdown carries the reasoning, the visual carries the picture; neither repeats the other.${plan.reuse ? "\n- Reuse: prefer built-in components and one <netra-template> rendered with data (see COMPONENTS) over repeating markup." : ""}`;
}
