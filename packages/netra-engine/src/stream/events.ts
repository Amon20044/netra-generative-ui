import type { ResponsePlan } from "../planner/plan.js";
import type {
  ArtifactKind,
  ArtifactMode,
  ArtifactStreamEvent,
  ReviewFindingInfo,
  SceneBuildOp,
} from "../types/stream.js";

/**
 * Typed factory helpers for every protocol event. Using these keeps the
 * server producer honest and gives the client exhaustive types.
 */
export const event = {
  mode: (mode: ArtifactMode): ArtifactStreamEvent => ({ type: "mode", mode }),

  plan: (plan: ResponsePlan): ArtifactStreamEvent => ({ type: "plan", plan }),

  stage: (
    id: string,
    label: string,
    status: "start" | "done" | "error",
    detail?: string,
    sources?: Array<{ title: string; url: string }>,
    meta?: { role?: string; from?: string; ms?: number; needs?: string[] },
  ): ArtifactStreamEvent => ({
    type: "stage",
    id,
    label,
    status,
    ...(detail ? { detail } : {}),
    ...(sources?.length ? { sources: sources.slice(0, 8) } : {}),
    ...(meta?.role ? { role: meta.role } : {}),
    ...(meta?.from ? { from: meta.from } : {}),
    ...(meta?.ms !== undefined ? { ms: Math.round(meta.ms) } : {}),
    ...(meta?.needs?.length ? { needs: meta.needs.slice(0, 8) } : {}),
  }),

  templateDefine: (id: string, source: string): ArtifactStreamEvent => ({
    type: "template_define",
    id,
    source,
  }),

  messageStart: (messageId: string): ArtifactStreamEvent => ({
    type: "message_start",
    messageId,
  }),

  messageDelta: (messageId: string, delta: string): ArtifactStreamEvent => ({
    type: "message_delta",
    messageId,
    delta,
  }),

  messageDone: (messageId: string, content: string): ArtifactStreamEvent => ({
    type: "message_done",
    messageId,
    content,
  }),

  artifactStart: (
    artifactId: string,
    title: string,
    artifactType: ArtifactKind = "html",
    camouflage = false,
    source?: { template: string; data: unknown },
  ): ArtifactStreamEvent => ({
    type: "artifact_start",
    artifactId,
    title,
    artifactType,
    camouflage,
    ...(source ? { template: source.template, data: source.data } : {}),
  }),

  artifactDelta: (artifactId: string, delta: string): ArtifactStreamEvent => ({
    type: "artifact_delta",
    artifactId,
    delta,
  }),

  artifactSnapshot: (artifactId: string, html: string): ArtifactStreamEvent => ({
    type: "artifact_snapshot",
    artifactId,
    html,
  }),

  artifactDone: (artifactId: string, html: string, source?: {template:string; data:unknown}): ArtifactStreamEvent => ({
    ...(source ? { source } : {}),
    type: "artifact_done",
    artifactId,
    html,
  }),

  artifactReplace: (artifactId: string, html: string, reason: string, revision: number, source?: { template: string; data: unknown }, edit?: { edits: unknown[]; kind: "html" | "scene" }): ArtifactStreamEvent => ({
    type: "artifact_replace",
    artifactId,
    html,
    reason,
    revision,
    ...(source ? { template: source.template, data: source.data } : {}),
    ...(edit ? { edits: edit.edits.slice(0, 64), editKind: edit.kind } : {}),
  }),

  artifactRemove: (artifactId: string, reason: string): ArtifactStreamEvent => ({ type: "artifact_remove", artifactId, reason }),

  sceneBuild: (artifactId: string, ops: SceneBuildOp[]): ArtifactStreamEvent => ({ type: "scene_build", artifactId, ops }),

  review: (findings: ReviewFindingInfo[], fixed: number, removed: number, by: "rules" | "model"): ArtifactStreamEvent => ({
    type: "review",
    findings,
    fixed,
    removed,
    by,
  }),

  error: (message: string, recoverable = true): ArtifactStreamEvent => ({
    type: "error",
    message,
    recoverable,
  }),

  done: (): ArtifactStreamEvent => ({ type: "done" }),
};

/** Runtime guard that an unknown value is a protocol event. */
export function isArtifactStreamEvent(
  value: unknown,
): value is ArtifactStreamEvent {
  if (typeof value !== "object" || value === null) return false;
  const type = (value as { type?: unknown }).type;
  return (
    type === "mode" ||
    type === "plan" ||
    type === "stage" ||
    type === "template_define" ||
    type === "message_start" ||
    type === "message_delta" ||
    type === "message_done" ||
    type === "artifact_start" ||
    type === "artifact_delta" ||
    type === "artifact_snapshot" ||
    type === "artifact_done" ||
    type === "artifact_replace" ||
    type === "artifact_remove" ||
    type === "review" ||
    type === "scene_build" ||
    type === "error" ||
    type === "usage" ||
    type === "done"
  );
}
