"use client";

export { useArtifactStream } from "./useArtifactStream.js";
export { RunWorkspaceView, type RunWorkspaceViewProps } from "./RunWorkspaceView.js";
export { ComponentLibrary, type CachedComponent, type ComponentLibraryOptions } from "./componentLibrary.js";
export { emptyRunState, reduceRunEvent, foldRunEvents, summarizeRun, layerNodes, type RunState, type RunNode, type RunToolCall, type RunApproval } from "../agent/state.js";
export type { RunCommand } from "../agent/run.js";
export { MODULE_TOGGLES, type AgentModules, type RepairModule } from "../agent/modules.js";
export type { RunEvent } from "../agent/events.js";
export { ArtifactChat, type ArtifactChatProps } from "./ArtifactChat.js";
export { ArtifactMessage, type ArtifactMessageProps } from "./ArtifactMessage.js";
export { ArtifactBoundary, type ArtifactBoundaryProps } from "./ArtifactBoundary.js";
export { MarkdownMessage, type MarkdownMessageProps } from "./MarkdownMessage.js";
export { ArtifactRequestError } from "../errors/ArtifactRequestError.js";
export { STARTER_PROMPTS, type StarterPrompt } from "./starterPrompts.js";
export {
  STYLE_PRESETS,
  STYLE_PRESET_IDS,
  DEFAULT_STYLE_PRESET,
  getStylePreset,
  listStylePresets,
  isStylePresetId,
  resolveStyle,
  type StylePreset,
  type StylePresetId,
} from "../styles/presets.js";

// Re-export the iframe surface for convenience from the client entry.
export {
  HtmlArtifactCard,
  HtmlArtifactPreview,
  HtmlArtifactModal,
  HtmlArtifactToolbar,
  HtmlArtifactCodeView,
} from "../iframe/index.js";

export { renderTemplate, TemplateRegistry } from "../templates/engine.js";
export { BUILTIN_TEMPLATES, BUILTIN_TEMPLATE_IDS } from "../templates/builtins.js";
export { definePlugin, registerPlugin, type NetraPlugin } from "../plugins/plugin.js";
export { resolveIcons, renderIcon, registerIconSet, resolveIcon } from "../icons/registry.js";
export type { VisualReviewState, VisualReviewOptions } from "../types/client.js";
export type { ResponsePlan, PlanIntent, PlanVisual, PlanMotion, PlanDensity } from "../planner/plan.js";
export type {
  ChatMessage,
  MessagePart,
  ArtifactStreamStatus,
  UseArtifactStreamOptions,
  UseArtifactStreamReturn,
  HtmlArtifactCardProps,
  HtmlArtifactPreviewOptions,
  ArtifactAction,
  StageInfo,
} from "../types/client.js";
export type {
  HtmlArtifact,
  ArtifactTheme,
  ArtifactPresentation,
} from "../types/artifact.js";
export { MotionControl, type MotionControlProps } from "./MotionControl.js";
export { useMotionSettings, getMotionSettings, setMotionSettings, subscribeMotion, postMotion, MOTION_MIN, MOTION_MAX, type MotionSettings } from "./motion.js";
export { rebaseEdit } from "./rebaseEdit.js";
export { probeHtml, scoreIssues, runReviewLoop, isPlausibleRewrite, MAX_REPAIR_ROUNDS, DEFAULT_PROBE_BUILD, type ProbeIssue, type ProbeReport, type ProbeOptions, type ReviewLoopDeps, type ReviewLoopResult } from "./visualReview.js";
export { AgentTrailView, type AgentTrailViewProps } from "./AgentTrailView.js";
export { narrate, formatWorked, agentName, AGENT_NAMES } from "./narrate.js";

export { inspectHtml, asksForCode, type InspectOptions } from "./inspectHtml.js";
export { runPolishLoop, scoreInspection, lostContent, changedFacts, autoFixCss, MAX_POLISH_PASSES, type Inspection, type InspectIssue, type InspectShot, type CriticReply, type JudgeReply, type PolishPass, type PolishDeps, type PolishResult } from "./polishLoop.js";
