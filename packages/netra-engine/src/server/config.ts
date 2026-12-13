import { createDiagramStage } from "../pipeline/diagramStage.js";
import { MARKDOWN_SYSTEM_PROMPT } from "../prompts/markdownPrompt.js";
import { buildHtmlArtifactPrompt } from "../prompts/htmlArtifactPrompt.js";
import { buildFlowPrompt, buildVisualOnlyPrompt, type FlowPromptOptions } from "../prompts/flowPrompt.js";
import { mergePlugins } from "../plugins/plugin.js";
import { createResearchStage } from "../pipeline/research.js";
import { createSwarm } from "../pipeline/swarm.js";
import { createDesignStage } from "../pipeline/designer.js";
import type { PipelineStage } from "../pipeline/types.js";
import { resolveStyle } from "../styles/presets.js";
import { modelTextChunks } from "./modelAdapter.js";
import type {
  CoreMessage,
  CreateArtifactStreamResponseOptions,
  ResolvedServerConfig,
} from "../types/server.js";

/** Fill in defaults and precompute the prompts for a request. */
export function resolveServerConfig(
  options: CreateArtifactStreamResponseOptions,
): ResolvedServerConfig {
  const allowForms = options.allowForms ?? true;
  const allowScripts = options.allowScripts ?? false;
  const allowInlineStyles = options.allowInlineStyles ?? true;
  const allowStyleTags = options.allowStyleTags ?? true;
  const allowSvg = options.allowSvg ?? true;
  const allowExternalFonts = options.allowExternalFonts ?? false;
  const allowVideoEmbeds = options.allowVideoEmbeds ?? false;
  const game = options.game ?? false;
  // A game needs its importmap + module script kept; enabling game implies it.
  const allowModuleImports = options.allowModuleImports ?? game;

  const primitives = options.primitives ?? false;
  const resolved = resolveStyle({
    preset: options.stylePreset,
    styleProfile: options.styleProfile,
    theme: options.theme,
  });
  const explicitStyle = Boolean(resolved.preset);

  const visuals = options.visuals ?? "always";
  // Per-request plugins stay in this request (prompt, docs, templates, icon sets); they are never registered process-wide.
  const plugins = options.plugins ?? [];
  const merged = mergePlugins(plugins);
  const builtins = options.builtins ?? true;
  const flowOptions: FlowPromptOptions = {
    visuals,
    scene3d: options.scene3d !== false,
    icons: options.icons ?? true,
    toneMarks: options.toneMarks ?? false,
    builtins,
    followUps: options.followUps ?? false,
    pluginPrompt: [merged.prompt, options.instructions?.trim()].filter(Boolean).join("\n") || undefined,
    pluginDocs: merged.docs,
    allowScripts,
    allowExternalFonts,
    allowVideoEmbeds,
    allowForms,
    theme: resolved.theme,
    styleProfile: resolved.styleProfile,
  };

  // The middle, kept intact by default: research (when a search function exists), then any agents.
  const designer = options.designer && (typeof options.designer === "object" ? options.designer.generateText : undefined) || (options.designer ? options.generateText : undefined);
  const pipeline: PipelineStage[] = options.pipeline ?? [
    // The design director goes first: it starts during the intent decision and its brief joins the writer's instructions.
    // A named diagram kind (UML, ER, sequence, flowchart...) is drawn by the diagram engine; instant and deterministic.
    createDiagramStage(),
    ...(designer ? [createDesignStage({ generateText: designer, ...(typeof options.designer === "object" ? { timeoutMs: options.designer.timeoutMs } : {}) })] : []),
    ...(options.search && options.research !== false ? [createResearchStage({ ...(options.research || {}), search: options.search, generateText: (options.research || undefined)?.generateText ?? options.generateText })] : []),
    ...(options.agents?.length ? [createSwarm({ agents: options.agents, generateText: options.generateText })] : []),
  ];

  const htmlSystemPrompt =
    options.htmlSystemPrompt ??
    buildHtmlArtifactPrompt({
      styleProfile: resolved.styleProfile,
      allowScripts,
      allowExternalFonts,
      allowVideoEmbeds,
      allowForms,
      theme: resolved.theme,
      presentation: options.presentation,
      primitives,
      game,
    });

  return {
    messages: options.messages,
    query: options.query,
    generateTextStream: (args) => {
      args.abortSignal?.throwIfAborted();
      return modelTextChunks(options.generateTextStream(args), args.abortSignal, options.modelTimeouts);
    },
    mode: options.mode ?? "flow",
    generateText: options.generateText,
    classify: options.classify,
    system: options.system,
    markdownSystemPrompt: options.markdownSystemPrompt ?? MARKDOWN_SYSTEM_PROMPT,
    htmlSystemPrompt,
    htmlSystemPromptOverride: options.htmlSystemPrompt,
    flowSystemPrompt: buildFlowPrompt(flowOptions),
    flowPromptOptions: flowOptions,
    pipeline,
    hasSearch: options.research !== false && (Boolean(options.search) || pipeline.some((stage) => stage.providesSearch)),
    preferences: options.preferences,
    flowVisualPrompt: buildVisualOnlyPrompt(flowOptions),
    visuals,
    ensureVisual: options.ensureVisual ?? visuals === "always",
    planner: options.planner,
    smartIntent: options.smartIntent ?? true,
    review: options.review === false ? false : options.review === true || options.review === undefined ? {} : options.review,
    data: options.data,
    scenes: options.scenes,
    visualSources: options.visualSources,
    review3d: options.review3d,
    retryEdits: options.retryEdits !== false,
    parallelScene: options.scene3d === false ? false : options.parallelScene ?? false,
    scene3d: options.scene3d !== false,
    referenceImages: options.referenceImages ?? false,
    templates: { ...merged.templates, ...options.templates },
    ...(Object.keys(merged.iconSets).length ? { iconSets: merged.iconSets } : {}),
    builtins,
    styleProfile: resolved.styleProfile,
    theme: resolved.theme,
    presentation: options.presentation,
    explicitStyle,
    primitives,
    game,
    sanitize: {
      allowForms,
      allowScripts,
      allowInlineStyles,
      allowStyleTags,
      allowSvg,
      allowExternalFonts,
      allowVideoEmbeds,
      allowModuleImports,
    },
    temperature: options.temperature,
    flowParser: options.flowParser,
    snapshotIntervalMs: options.snapshotIntervalMs ?? "auto",
    abortSignal: options.abortSignal,
  };
}

/** Extract the latest user message text for classification. */
export function latestUserText(messages: CoreMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (!message || message.role !== "user") continue;
    return messageToText(message.content);
  }
  return "";
}

export function messageToText(content: CoreMessage["content"]): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) =>
        typeof part === "object" && part && "text" in part
          ? String((part as { text: unknown }).text ?? "")
          : "",
      )
      .join(" ")
      .trim();
  }
  return "";
}
