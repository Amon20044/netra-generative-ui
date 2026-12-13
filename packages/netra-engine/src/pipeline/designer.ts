import { runWithDeadline } from "../utils/deadline.js";
import { DIAGRAM_ASK } from "../diagram/mermaid.js";
import type { GenerateText } from "../types/server.js";
import type { PipelineStage } from "./types.js";

/**
 * The design director: an enhancer that thinks about the interface BEFORE the writer builds it. One short model call turns the question into a
 * concrete design brief (the job, the hero, the layout, how each piece of data is drawn, the one tonal moment, the interaction, the craft
 * details, and the generic version to avoid). The writer receives the brief beside its rules, so its tokens go into building a designed
 * screen instead of deciding on the fly and falling back to a row of label/value boxes.
 *
 * Never fatal: on a timeout or an empty answer the writer simply works without a brief.
 */
export const DESIGN_DIRECTOR_SYSTEM = `You are the design director of a product team known for interfaces people screenshot: Apple widgets, Linear, Arc, Things, Stripe dashboards. A writer will build ONE answer as live HTML visuals (inline SVG and CSS, dark host theme, a warm coral accent, a muted blue second colour). Before they start, you design it.

Think about the reader first: what must they understand or do in 3 seconds, and what would make them say "that's beautiful"? Then design the screen. Never accept the generic version (an icon tile + title + a row of identical label/value boxes); find the form that fits THIS content.

Reply with a brief in exactly this shape, at most 80 words, terse fragments (a few words per line), no preamble:
JOB: the one thing the reader gets from it, in one line.
LAYOUT: the archetype and grid. Choose from: a hero number with a drawn chart; a bento of 2-6 tiles of UNEQUAL size (say which tile is wide or tall); a time axis (agenda, timeline); an input -> process -> result flow; a diagram or map (arc, orbit, cross-section); a comparison; one focused tool (controls above a live result). Say how it reflows on a phone.
PIECES: one line per tile or region: what it shows (real, specific, plausible values, names, units, times), HOW it is drawn (smooth area chart with gradient fill and end dot, segmented bar with labelled rows, positioned blocks on an hour axis, arc with progress, ring, track with marker, tinted list items with avatars...), and its size in the hierarchy.
HERO: the single biggest element and its exact text (for example "$328.6K" at 48px).
TONE: which ONE tile, if any, gets a tonal moment (solid accent fill with dark text, or a deep night/sky gradient) and why; everything else neutral surface with hairlines; colour roles for categories.
INTERACTION: what the reader can change (segmented pills, slider, step, toggle), its starting state (a typical, informative value, never zero), and what visibly responds.
CRAFT: three precise details that make it feel premium (type contrast, a 3px coloured left bar on tinted blocks, a small corner arrow, an end dot on a line, tabular figures, units in muted small type, pill buttons, 20-28px radii).
AVOID: the bland version of this answer, in one line.`;

export interface DesignStageOptions {
  /** The model that designs. A capable model gives better briefs; a fast one keeps the latency low. */
  generateText: GenerateText;
  /** Hard limit (default 9 s). The stage starts while the intent is still being decided, so most of it is hidden. */
  timeoutMs?: number;
  /** Longest brief handed to the writer (characters). Default 1800. */
  maxChars?: number;
}

export function createDesignStage(options: DesignStageOptions): PipelineStage {
  const max = options.maxChars ?? 1800;
  return {
    id: "design",
    label: "Sketching the layout",
    timeoutMs: options.timeoutMs ?? 9000,
    // Nothing later reads the brief, so research runs beside it instead of after it.
    concurrent: true,
    // A designed screen only matters when the answer draws a flat interface: not for plain text, not for a 3D scene or a quiz.
    // Not for a named diagram (UML, ER, sequence...): the diagram engine lays those out, and a "bento of tiles" brief pulls the writer away from it.
    when: ({ plan, query }) => plan.visual !== "none" && (plan.medium === "ui" || plan.medium === "chart") && !DIAGRAM_ASK.test(query),
    // Starts with the instant rule plan, while the intent engine thinks; reused whenever the final plan still draws a visual.
    prefetchKey: ({ plan }) => (plan.visual === "none" ? "none" : "visual"),
    async run(ctx) {
      // A sketch that is late is simply skipped: the writer never waits on it, and the reader never sees a failure for it.
      const budget = Math.max(1000, (options.timeoutMs ?? 9000) - 300);
      const history = ctx.messages.filter((m) => m.role === "user" && typeof m.content === "string").slice(-4, -1).map((m) => String(m.content).slice(0, 200));
      const text = await runWithDeadline((signal) => options.generateText({
        system: DESIGN_DIRECTOR_SYSTEM,
        prompt: [
          `Question: ${ctx.query.slice(0, 1200)}`,
          history.length ? `Earlier in the conversation: ${JSON.stringify(history)}` : "",
          `Director's plan: medium ${ctx.plan.medium}, intent ${ctx.plan.intent}, motion ${ctx.plan.motion}, density ${ctx.plan.density}, suggested form: ${ctx.plan.form}.`,
        ].filter(Boolean).join("\n"),
        temperature: 0.5,
        abortSignal: signal,
      }), budget, "design", ctx.signal).catch(() => null);
      if (text === null) return { detail: "skipped to keep things fast" };
      const brief = String(text ?? "").replace(/```[a-z]*\n?|```/gi, "").trim();
      if (!/JOB:|LAYOUT:/i.test(brief)) return { detail: "no brief; the writer designs on its own" };
      const clipped = brief.length > max ? `${brief.slice(0, max)}…` : brief;
      const layout = /LAYOUT:\s*([^\n]+)/i.exec(clipped)?.[1]?.trim() ?? "";
      return {
        trust: "instructions",
        context: `DESIGN BRIEF (written for this answer by the design director: build the visuals to this design, within the rules above; adapt only where a rule forbids something)\n${clipped}`,
        // The reader sees what will be drawn, never the brief's grid, pixel or breakpoint notes.
        detail: readerSummary(layout) || "brief ready",
      };
    },
  };
}

/** First clause of the brief's LAYOUT line, minus grid columns, pixel sizes and breakpoints: "hero number + chart over a log stream". */
function readerSummary(layout: string): string {
  const first = (layout.split(/[.;:(]|\s[-–—]\s/)[0] ?? "")
    .replace(/\b\d+\s*(?:px|col(?:umn)?s?|-col)\b|\b(?:full-width|12-col|grid|breakpoint|phone|desktop|mobile)\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,+&-]+|[\s,+&-]+$/g, "")
    .trim();
  if (first.length < 8) return "";
  return first.length > 80 ? `${first.slice(0, 79)}…` : first;
}
