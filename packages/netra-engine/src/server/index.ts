export { createArtifactStreamResponse } from "./createArtifactStreamResponse.js";
export { createModelAdapter, textOfModelEvent, textOfModelResponse, ModelStalledError, type ModelTimeouts } from "./modelAdapter.js";
export {
  createArtifactRoute,
  type ArtifactRouteConfig,
  type ArtifactRouteBody,
  type ArtifactRouteOptions,
} from "./createArtifactRoute.js";
export { createSseResponse } from "./createSseResponse.js";
export { polishOnce, judgePair, POLISH_SYSTEM, JUDGE_SYSTEM, type PolishReply } from "./polishReview.js";
export { createReviewResponse, type ReviewRequestBody, type ReviewResponseOptions } from "./createReviewResponse.js";
export {
  streamMarkdown,
  streamMarkdownFromTextStream,
  type MarkdownTextStreamOptions,
} from "./createMarkdownStream.js";
export {
  streamHtmlArtifact,
  streamHtmlArtifactFromTextStream,
  autoSnapshotInterval,
  type HtmlArtifactStreamResult,
  type HtmlArtifactTextStreamOptions,
} from "./createHtmlArtifactStream.js";
export {
  streamFlow,
  streamFlowFromTextStream,
  FlowRun,
  withEvidence,
  type FlowStreamResult,
  type FlowTextStreamOptions,
} from "./createFlowStream.js";
export { resolveServerConfig, latestUserText } from "./config.js";

// Re-export the pieces a server integrator commonly needs.
export { classifyMode, classifyByRules } from "../classifier/index.js";
export {
  CircuitBreaker,
  MemoryCircuitStore,
} from "../circuit-breaker/index.js";
export { sanitizeHtml, sanitize } from "../sanitizer/index.js";
export {
  resolvePlan,
  planByRules,
  planToDirection,
  effortForPlan,
  decide,
  readSignals,
  refusalSignals,
  REFUSALS,
  DECISION_RULES,
  decisionGraphMermaid,
  decisionRulesMarkdown,
  PLAIN_PLAN,
} from "../planner/plan.js";
export type { Planner, PlannerProposal, ResponsePlan, Refusal } from "../planner/plan.js";
export type { PlanContext } from "../planner/graph.js";
export { createModelPlanner } from "../planner/modelPlanner.js";
export {
  createResearchStage,
  createSwarm,
  researcherAgent,
  modelerAgent,
  defaultSwarm,
  wikipediaSearch,
  WIKIMEDIA_USER_AGENT,
  answeringParagraphs,
  wikimediaEnterpriseSearch,
  wikimediaTokenProvider,
  infoboxFacts,
  sectionText,
  runPipeline,
  topicOf,
  pointsAtOwnThings,
} from "../pipeline/index.js";
export type { WikimediaCredentials, WikimediaTokenStore, WikimediaStoredTokens, WikimediaTokenStatus, WikimediaTokenSource } from "../pipeline/index.js";
export { definePlugin, registerPlugin, unregisterPlugin, listPlugins, mergePlugins, type NetraPlugin } from "../plugins/plugin.js";
export { BUILTIN_TEMPLATES, BUILTIN_TEMPLATE_IDS, builtinSources } from "../templates/builtins.js";
export {
  TemplateRegistry,
  compileTemplate,
  renderCompiled,
  renderTemplate,
  describeData,
  resolveDataRef,
} from "../templates/engine.js";
export {
  StreamingFlowParser,
  parseFlow,
  type FlowEvent,
  type FlowDiagnostic,
  type FlowParserOptions,
  type ParsedFlowSegment,
} from "../artifacts/flowParser.js";
export {
  buildFlowPrompt,
  buildFlowContext,
  buildVisualOnlyPrompt,
  buildScene3dRule,
  type FlowPromptOptions,
  type FlowVisuals,
} from "../prompts/flowPrompt.js";
export {
  parseArtifactEnvelope,
  StreamingEnvelopeParser,
} from "../artifacts/artifactEnvelope.js";
export {
  buildHtmlArtifactPrompt,
  HTML_ARTIFACT_SYSTEM_PROMPT,
  MARKDOWN_SYSTEM_PROMPT,
  HUMAN_VOICE,
} from "../prompts/index.js";

export type * from "../types/index.js";
export { reviewSceneOnce, type SceneReviewInput, type SceneReviewResult } from "./sceneReview.js";
export { spliceScene, extractSceneBlock, SCENE_MARK, SceneFeed } from "./parallelScene.js";
