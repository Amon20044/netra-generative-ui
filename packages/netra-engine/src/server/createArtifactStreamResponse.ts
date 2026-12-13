import { AgentTrail } from "../core/agents.js";
import { classifyMode } from "../classifier/classifyMode.js";
import { classifyByRules } from "../classifier/rules.js";
import { CircuitBreaker } from "../circuit-breaker/circuitBreaker.js";
import { MemoryCircuitStore } from "../circuit-breaker/memoryCircuitStore.js";
import { event } from "../stream/events.js";
import type { ArtifactStreamProducer, Emit } from "../core/lifecycle.js";
import { latestUserText, messageToText, resolveServerConfig } from "./config.js";
import { runWithDeadline } from "../utils/deadline.js";
import { createSseResponse } from "./createSseResponse.js";
import { streamHtmlArtifact } from "./createHtmlArtifactStream.js";
import { streamMarkdown } from "./createMarkdownStream.js";
import { streamFlow } from "./createFlowStream.js";
import { planByRules, resolvePlan } from "../planner/plan.js";
import { prefetchStages } from "../pipeline/run.js";
import { createModelPlanner } from "../planner/modelPlanner.js";
import { buildHtmlArtifactPrompt } from "../prompts/htmlArtifactPrompt.js";
import type {
  CreateArtifactStreamResponseOptions,
  GenerateTextStream,
  ResolvedServerConfig,
} from "../types/server.js";
import type { ArtifactMode } from "../types/stream.js";
import type { ArtifactPresentation } from "../types/artifact.js";

const adapterBreakers = new WeakMap<GenerateTextStream, CircuitBreaker>();

function breakerFor(adapter: GenerateTextStream): CircuitBreaker {
  let breaker = adapterBreakers.get(adapter);
  if (!breaker) {
    breaker = new CircuitBreaker({ store: new MemoryCircuitStore() });
    adapterBreakers.set(adapter, breaker);
  }
  return breaker;
}

/**
 * The package's primary server entry point. Classifies the request (unless a
 * mode is forced), emits a `mode` event, then streams the appropriate response
 * as Server-Sent Events. Returns a `Response` ready to return from a Next.js
 * route handler (or any Web-standard handler).
 */
export function createArtifactStreamResponse(
  options: CreateArtifactStreamResponseOptions,
): Response {
  const config = resolveServerConfig(options);
  const htmlBreaker = options.circuitBreaker ?? breakerFor(options.generateTextStream);

  const producer: ArtifactStreamProducer = async (emit: Emit, cancelSignal) => {
    if (cancelSignal) config.abortSignal = config.abortSignal ? AbortSignal.any([config.abortSignal, cancelSignal]) : cancelSignal;
    config.abortSignal?.throwIfAborted();
    const mode = await resolveMode(config.mode, config, htmlBreaker);
    config.abortSignal?.throwIfAborted();
    emit(event.mode(mode));

    if (mode === "markdown") {
      await streamMarkdown(config, emit);
      emit(event.done());
      return;
    }

    if (mode === "flow") {
      const trail = new AgentTrail(emit);
      try {
        const context = planContext(config);
        const hostPlanner = config.planner;
        // While a host intent engine thinks (a model call, seconds), research starts on the instant rule plan; its result is reused when
        // the final plan asks the same of it, so the student does not wait for the two one after the other.
        const prefetched = hostPlanner && config.pipeline.length
          ? prefetchStages(config.pipeline, { query: context.query, messages: config.messages, plan: planByRules(context), signal: config.abortSignal, generateText: config.generateText })
          : undefined;
        const planner = hostPlanner
          ? () => runWithDeadline((signal) => hostPlanner({ ...context, signal }), 4000, "planner", config.abortSignal)
          : config.smartIntent && config.generateText && planByRules(context).confidence === "low"
            ? createModelPlanner(config.generateText) : undefined;
        const plan = await trail.run(
          "intent",
          "Understanding the question",
          "intent",
          () => resolvePlan(context, planner),
          (p) => `${p.medium === "3d" ? "3D scene" : p.medium === "ui" ? "interactive visual" : p.medium}${p.source === "model" ? (hostPlanner ? " (intent engine)" : " (model second opinion)") : ""}`,
        );
        config.abortSignal?.throwIfAborted();
        emit(event.plan(plan));
        await streamFlow(config, emit, plan, trail, prefetched);
        if (!config.abortSignal?.aborted) htmlBreaker.recordSuccess();
      } catch (err) {
        if (!config.abortSignal?.aborted) htmlBreaker.recordFailure();
        const message = err instanceof Error ? err.message : String(err);
        // Recoverable: text and visuals streamed so far are kept and reconciled.
        emit(event.error(`Generation failed: ${message}`, true));
      }
      emit(event.done());
      return;
    }

    try {
      await streamHtmlArtifact(resolveHtmlConfigForMode(config, mode), emit);
      if (!config.abortSignal?.aborted) htmlBreaker.recordSuccess();
    } catch (err) {
      if (!config.abortSignal?.aborted) htmlBreaker.recordFailure();
      const message = err instanceof Error ? err.message : String(err);
      // Recoverable: the client keeps the last valid snapshot it received.
      emit(event.error(`Artifact generation failed: ${message}`, true));
    }

    emit(event.done());
  };

  return createSseResponse(producer);
}

function planContext(config: ResolvedServerConfig) {
  return {
    query: config.query ?? latestUserText(config.messages),
    signal: config.abortSignal,
    history: config.messages
      .filter((m) => m.role === "user")
      .slice(0, -1)
      .map((m) => messageToText(m.content))
      .slice(-12),
    preferences: config.preferences,
    turns: config.messages.filter((m) => m.role === "assistant").length,
    hasData: config.data !== undefined,
    hasTemplates: Boolean(config.templates && Object.keys(config.templates).length),
    hasSearch: config.hasSearch,
    visuals: config.visuals,
    capabilities: {
      scene3d: config.scene3d && config.sanitize.allowScripts && (config.builtins || Boolean(config.templates?.scene3d)),
      quiz: config.sanitize.allowScripts && (config.builtins || Boolean(config.templates?.quiz)),
      narrate: config.sanitize.allowScripts,
      followUps: Boolean(config.flowPromptOptions.followUps),
    },
    scenes: Math.max(Object.keys(config.scenes ?? {}).length, config.messages.reduce((n, m) => n + (typeof m.content === "string" ? (m.content.match(/\[3D scene id=/g)?.length ?? 0) : 0), 0)),
  };
}

async function resolveMode(
  requested: CreateArtifactStreamResponseOptions["mode"],
  config: ResolvedServerConfig,
  htmlBreaker: CircuitBreaker,
): Promise<ArtifactMode> {
  if (requested === "markdown") return "markdown";
  if (requested === "flow") return htmlBreaker.allowRequest() ? "flow" : "markdown";
  if (requested === "artifact" || requested === "html_artifact") {
    // Honor an explicit request, but still respect an open circuit.
    return htmlBreaker.allowRequest() ? "artifact" : "markdown";
  }
  if (requested === "generative_ui") {
    return htmlBreaker.allowRequest() ? "generative_ui" : "markdown";
  }

  // auto
  const query = config.query ?? latestUserText(config.messages);
  const classify = config.classify;
  const classification = classify
    ? await runWithDeadline((signal) => classify({ query, messages: config.messages, abortSignal: signal }), 4000, "classification", config.abortSignal)
        .catch(() => classifyByRules(query))
    : await classifyMode({
        generateText: config.generateText,
        query,
        abortSignal: config.abortSignal,
      });
  const raw = typeof classification === "string" ? classification : classification?.mode;
  let mode = raw === "flow" || raw === "markdown" || raw === "generative_ui" || raw === "artifact" || (raw as string) === "html_artifact"
    ? normalizeMode(raw) : classifyByRules(query).mode;

  // Deterministic override: if the request explicitly signals an inline /
  // camouflage / generative-UI intent, prefer that over a model "artifact" pick
  // (the model often labels a UI showcase as a standalone document). This is
  // what keeps "generative UI", "camouflage", "showcase", etc. transparent.
  if (mode === "artifact" && classifyByRules(query).mode === "generative_ui") {
    mode = "generative_ui";
  }

  if (mode !== "markdown" && !htmlBreaker.allowRequest()) {
    return "markdown";
  }
  return mode;
}

function normalizeMode(mode: ArtifactMode | "html_artifact"): ArtifactMode {
  return mode === "html_artifact" ? "artifact" : mode;
}

function resolveHtmlConfigForMode(
  config: ResolvedServerConfig,
  mode: ArtifactMode,
): ResolvedServerConfig {
  if (mode === "flow") return config; // handled by streamFlow
  const presentation: ArtifactPresentation =
    mode === "generative_ui" ? "seamless" : "card";
  const seamless = presentation === "seamless";

  if (config.htmlSystemPromptOverride) {
    return { ...config, presentation };
  }

  return {
    ...config,
    htmlSystemPrompt: buildHtmlArtifactPrompt({
      // Camouflage must match the host (theme + style profile). A standalone
      // artifact is its OWN world: give it full creative freedom — no host
      // theme and no imposed style profile, so it picks the best design
      // (any palette, light/dark/vivid) per the request.
      styleProfile: seamless || config.explicitStyle ? config.styleProfile : undefined,
      allowScripts: config.sanitize.allowScripts,
      allowExternalFonts: config.sanitize.allowExternalFonts,
      allowVideoEmbeds: config.sanitize.allowVideoEmbeds,
      allowForms: config.sanitize.allowForms,
      theme: seamless || config.explicitStyle ? config.theme : undefined,
      presentation,
      primitives: config.primitives,
      game: config.game,
    }),
    presentation,
  };
}
