/**
 * The wire protocol shared by the server stream producer and the client
 * consumer. Every response begins with a `mode` event so the frontend knows
 * whether to render a markdown bubble or an artifact card.
 */

/**
 * - `flow`: Markdown with generative UI embedded between paragraphs (the
 *   ChatGPT-style default). Text and visuals arrive interleaved.
 * - `markdown`: plain Markdown only.
 * - `artifact`: one standalone, framed document.
 * - `generative_ui`: one seamless, whole-answer UI (no prose around it).
 */
export type ArtifactMode = "flow" | "markdown" | "artifact" | "generative_ui";
export type LegacyArtifactMode = "html_artifact";
export type AnyArtifactMode = ArtifactMode | LegacyArtifactMode;

/** The only artifact kind supported in v1. */
export type ArtifactKind = "html";

import type { ResponsePlan } from "../planner/plan.js";

export interface ModeEvent {
  type: "mode";
  mode: ArtifactMode;
}

export interface MessageStartEvent {
  type: "message_start";
  messageId: string;
}

export interface MessageDeltaEvent {
  type: "message_delta";
  messageId: string;
  delta: string;
}

export interface MessageDoneEvent {
  type: "message_done";
  messageId: string;
  content: string;
}

export interface ArtifactStartEvent {
  type: "artifact_start";
  artifactId: string;
  title: string;
  artifactType: ArtifactKind;
  /** True when the client should render this with camouflage/seamless chrome. */
  camouflage?: boolean;
  /** Set when the block was rendered deterministically from a template + data. */
  template?: string;
  /** The JSON the template was rendered with (lets a client re-render or clone it). */
  data?: unknown;
}

/** Progress of a pipeline stage (research, agents...). Lets the UI show "Researching..." and the sources found. */
export interface StageEvent {
  type: "stage";
  id: string;
  label: string;
  status: "start" | "done" | "error";
  detail?: string;
  sources?: Array<{ title: string; url: string }>;
  /** Which agent did this step: intent, research, composer, builder, reviewer, repairer, editor (or a host agent's role). */
  role?: string;
  /** The step that handed work to this one (the pipeline is a chain of handoffs). */
  from?: string;
  /** How long the step took, when done. */
  ms?: number;
  /** Ids of steps whose output this one waits for (a specialist's dependencies): the edges of the live DAG. */
  needs?: string[];
}

/** The director's decision for this answer; sent right after `mode`. */
export interface PlanEvent {
  type: "plan";
  plan: ResponsePlan;
}

/** A reusable component became available (designed by the model or the host). */
export interface TemplateDefineEvent {
  type: "template_define";
  id: string;
  source: string;
}

export interface ArtifactDeltaEvent {
  type: "artifact_delta";
  artifactId: string;
  delta: string;
}

export interface ArtifactSnapshotEvent {
  type: "artifact_snapshot";
  artifactId: string;
  html: string;
}

export interface ArtifactDoneEvent {
  /** Authoritative source when a progressive visual started from a partial tree. */
  source?: {template: string; data: unknown};
  type: "artifact_done";
  artifactId: string;
  html: string;
}

/** One problem the reviewer found in a visual. */
export interface ReviewFindingInfo {
  rule: string;
  severity: "error" | "warn" | "info";
  message: string;
  artifactId?: string;
}

/**
 * Correction: a finished visual was reviewed and rewritten. Replaces the artifact's content in place
 * (same id, same position in the message); `revision` counts the replacements.
 */
export interface ArtifactReplaceEvent {
  type: "artifact_replace";
  artifactId: string;
  html: string;
  reason: string;
  revision: number;
  /** Set when the replacement is a deterministic re-render of a component. */
  template?: string;
  data?: unknown;
  /**
   * The edit operations that produced this replacement (HTML edits or scene patches). A client whose copy of the visual changed
   * after the request was sent (a review fix landed meanwhile) re-applies these to its newer copy instead of overwriting it.
   */
  edits?: unknown[];
  editKind?: "html" | "scene";
}

/** Deletion: a visual was reviewed and judged broken beyond repair (or wrong for the question). The client removes it. */
export interface ArtifactRemoveEvent {
  type: "artifact_remove";
  artifactId: string;
  reason: string;
}

/** The review's verdict for this answer: what was found and what was done about it. */
export interface ReviewEvent {
  type: "review";
  findings: ReviewFindingInfo[];
  fixed: number;
  removed: number;
  /** `rules` = deterministic checks only; `model` = a model also repaired what the rules found. */
  by: "rules" | "model";
}

/** One step of a live 3D build: header fields, a part that just finished, or the final scene (which the viewer crossfades to). */
export type SceneBuildOp =
  | { op: "meta"; set: Record<string, unknown> }
  /** A part appeared (`stack`: its layers, e.g. ["sphere", "shell 0.1", "− cut"]). */
  | { op: "add"; part: Record<string, unknown>; stack?: string[] }
  /** A part changed: a modifier was applied, a boolean cut it, it moved or was recoloured. */
  | { op: "update"; part: Record<string, unknown>; stack?: string[] }
  /** A part was deleted (or consumed by a boolean). */
  | { op: "remove"; id: string }
  | { op: "set"; spec: Record<string, unknown> };

/**
 * A 3D scene is being built live: the viewer shows an empty stage and adds parts as they arrive (parents first), like watching a model being made.
 * Sent between `artifact_start` and `artifact_done` of a scene; clients that do not know it simply show the finished scene.
 */
export interface SceneBuildEvent {
  type: "scene_build";
  artifactId: string;
  ops: SceneBuildOp[];
}

export interface ErrorEvent {
  type: "error";
  message: string;
  recoverable: boolean;
}

export interface DoneEvent {
  type: "done";
}

/** What the answer cost, summed over every model call in it (sent by hosts that meter their provider). */
export interface UsageEvent {
  type: "usage";
  /** US dollars at the provider's list price for the model(s) used. */
  usd: number;
  /** Plan allowance used, when the provider bills a subscription (US dollars). */
  allowance?: number;
  inputTokens?: number;
  /** Input tokens served from the provider's prompt cache (billed lower). */
  cachedTokens?: number;
  /** The largest single prompt of the turn: how full the model's context window got. */
  contextTokens?: number;
  outputTokens?: number;
  calls?: number;
  model?: string;
  /** The host answered with a fallback model, for example because a plan's allowance ran out. `resetAt` is when the usual model is back (ms since epoch). */
  fallback?: { model: string; resetAt?: number };
}

export type ArtifactStreamEvent =
  | ModeEvent
  | PlanEvent
  | StageEvent
  | TemplateDefineEvent
  | MessageStartEvent
  | MessageDeltaEvent
  | MessageDoneEvent
  | ArtifactStartEvent
  | ArtifactDeltaEvent
  | ArtifactSnapshotEvent
  | ArtifactDoneEvent
  | ArtifactReplaceEvent
  | ArtifactRemoveEvent
  | ReviewEvent
  | SceneBuildEvent
  | ErrorEvent
  | UsageEvent
  | DoneEvent;

export type ArtifactStreamEventType = ArtifactStreamEvent["type"];
