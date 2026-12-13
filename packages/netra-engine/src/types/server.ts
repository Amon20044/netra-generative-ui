import type { ReviewOptions } from "../review/review.js";
import type { CircuitBreaker } from "../circuit-breaker/circuitBreaker.js";
import type {
  ArtifactPresentation,
  ArtifactStyleProfile,
  ArtifactTheme,
} from "./artifact.js";
import type { ArtifactModeOption } from "./config.js";
import type { StylePreset, StylePresetId } from "../styles/presets.js";
import type { ArtifactMode } from "./stream.js";
import type { FlowPromptOptions, FlowVisuals } from "../prompts/flowPrompt.js";
import type { Planner, UserPreferences } from "../planner/plan.js";
import type { NetraPlugin } from "../plugins/plugin.js";
import type { Agent, PipelineStage, SearchFn } from "../pipeline/types.js";
import type { ResearchOptions } from "../pipeline/research.js";

export type CoreMessageRole = "system" | "user" | "assistant" | "tool";

export interface CoreTextPart {
  type?: string;
  text?: string;
}

export type CoreMessageContent =
  | string
  | CoreTextPart[]
  | Record<string, unknown>[]
  | null
  | undefined;

export interface CoreMessage {
  role: CoreMessageRole;
  content: CoreMessageContent;
}

/** How hard a model call should think. `instant` = no extra reasoning (the fastest first token). */
export type ThinkingEffort = "instant" | "low" | "medium" | "high";

export interface GenerateTextStreamOptions {
  system?: string;
  messages: CoreMessage[];
  temperature?: number;
  abortSignal?: AbortSignal;
  /**
   * The thinking level the planner chose for this call (flow mode): set on the answer and 3D-model calls, absent on repairs and
   * follow-ups. Hosts with an "auto" setting pass it to the model; hosts with a fixed level ignore it.
   */
  effort?: ThinkingEffort;
}

export type GenerateTextStream = (
  options: GenerateTextStreamOptions,
) => AsyncIterable<string> | Promise<AsyncIterable<string>>;

export interface GenerateTextOptions {
  system?: string;
  prompt: string;
  temperature?: number;
  abortSignal?: AbortSignal;
  /** Pictures to look at with the prompt (data URLs), e.g. the 3D contact sheet; hosts send them only to models that can see. */
  images?: string[];
}

export type GenerateText = (
  options: GenerateTextOptions,
) => string | Promise<string>;

export interface ClassifyRequest {
  query: string;
  messages: CoreMessage[];
  abortSignal?: AbortSignal;
}

export interface ClassificationDecision {
  mode: ArtifactMode;
  reason?: string;
  source?: string;
}

export type ClassifyRequestHandler = (
  request: ClassifyRequest,
) => ArtifactMode | ClassificationDecision | Promise<ArtifactMode | ClassificationDecision>;

/**
 * Options for {@link createArtifactStreamResponse}. Provider SDKs stay outside
 * the package; pass their streaming text output through `generateTextStream`.
 */
export interface CreateArtifactStreamResponseOptions {
  /** The user's actual question when messages also contain attached documents or host-added context. Used for routing and search. */
  query?: string;
  /** Conversation history in a small provider-neutral message shape. */
  messages: CoreMessage[];
  /** Generate the assistant response as plain text chunks. */
  generateTextStream: GenerateTextStream;
  /**
   * Give up on a model that stops sending text, with a clear error instead of an endless wait.
   * Defaults: 120 s for the first chunk (thinking models), 60 s between chunks. 0 disables either.
   */
  modelTimeouts?: { firstChunkMs?: number; idleMs?: number };
  /**
   * HTML failure tracking for this backend. By default each streaming adapter function
   * has its own breaker. Pass a stable breaker when creating request-bound adapters
   * for the same model and account.
   */
  circuitBreaker?: CircuitBreaker;

  /**
   * Response mode. `flow` (default) streams Markdown with generative UI woven in
   * between paragraphs; `markdown`, `artifact` and `generative_ui` force the
   * older single-shape modes; `auto` runs the classifier first.
   */
  mode?: ArtifactModeOption;
  /**
   * `flow` only. `"always"` (default) requires a visual in every explanatory
   * answer (animated for processes and algorithms) and reconciles a miss with a
   * short follow-up generation; `"auto"` lets the model decide.
   */
  visuals?: FlowVisuals;
  /**
   * `flow` only. When the model skipped the required visual, run one extra
   * generation that appends it. Default `true` when `visuals` is `"always"`.
   */
  ensureVisual?: boolean;
  /**
   * What the user (or your settings screen) wants: `{animation: "off"}` never
   * animates, `{narrate: "off"}` never plays walkthroughs, `{visuals: "off"}` is plain
   * Markdown, `"on"` leans in. Auto (default) lets the decision graph choose per
   * message. "no animations" typed by the user also sticks for the whole conversation.
   */
  preferences?: UserPreferences;
  /**
   * Let the model give a second opinion on questions the rules are unsure about (the answer is only a "question", with no topic signal).
   * Needs `generateText`. Costs one tiny call (about 4 s deadline, temperature 0) only for those questions; failures keep the rules.
   * Default `true`. User refusals and preferences are never overridden.
   */
  smartIntent?: boolean;
  /**
   * The review harness: every finished visual is checked against the review rules (dead controls, scripts that throw in the sandbox,
   * leaked Markdown, missing animation or interaction...). Fixable problems are repaired (deterministically, then by a model rewrite that is
   * accepted only if it scores better), and broken visuals are removed. Streams as `artifact_replace`, `artifact_remove` and `review`.
   * `true` (default) | `false` | options. Needs `generateText` or `generateTextStream` for model repairs; the rules always run.
   */
  review?: boolean | ReviewOptions;
  /**
   * 3D generation (default true). `false` switches it off completely: the director never picks 3D, and no 3D rule, asset catalogue or
   * scene component reaches the prompt (a much shorter prompt). Scenes already in the conversation still render on the client.
   */
  scene3d?: boolean;
  /**
   * Maximum rounds of geometry review for authored scenes (default 2, 0 disables it). A critic receives measured findings and three text views.
   * The server publishes a complete patch only after the geometry score improves. A failed user-requested edit can still be retried once.
   */
  review3d?: number;
  /** Allow a model call to correct rejected HTML or scene edits (default true). */
  retryEdits?: boolean;
  /**
   * Build a new 3D scene in parallel with the prose (default false). A separate modeler call writes the scene while the composer writes
   * the explanation and any 2D visuals, marking where the model belongs; the finished scene is placed at that point (or at the next
   * paragraph break after it). The answer takes as long as the slower of the two instead of both in turn. Falls back to the usual
   * "add the 3D scene" pass if the modeler fails. Used only for the first 3D scene of a conversation (not for edits).
   */
  parallelScene?: boolean;
  /**
   * Show the 3D modeler a reference photo of the subject (the lead image of the best-matching Wikipedia article) so proportions and
   * silhouette match the real thing. Only for models that can see images (default false). Used with `parallelScene`.
   */
  referenceImages?: boolean;
  /**
   * The director. Runs before generation and decides whether the answer needs a
   * visual, whether it should move, how dense it is and whether to reuse
   * components. Default: a deterministic rules planner (no latency, no tokens).
   * Pass a function to back it with a model; whatever it omits is filled by rules.
   */
  planner?: Planner;
  /**
   * JSON the host wants shown. The model sees only its SHAPE and renders designed
   * components from it with `source="data.path"`; the engine copies the values, so
   * large payloads cost no output tokens and values are never mistyped.
   */
  data?: unknown;
  /**
   * 3D scenes already in this conversation, by artifact id (the client sends them; see `useArtifactStream`). The model never reads this JSON:
   * it gets a compact outline (ids, measurements, ops) and answers with small patches (`edit="ID"`), so changing or adding to a scene costs a
   * few hundred tokens instead of rewriting it. Untrusted: every scene is normalised and bounded.
   */
  scenes?: Record<string, unknown>;
  /**
   * Generative UI already in this conversation, by artifact id (`{ title, html }`; the client sends the last few, see `useArtifactStream`).
   * The model can change one in place with `<netra-ui edit="ID">[edits]</netra-ui>`: exact find/replace or element-level edits, applied on the
   * server and streamed back as a replacement of that same visual. Untrusted: bounded and re-sanitised.
   */
  visualSources?: Record<string, unknown>;
  /**
   * Pre-designed components (`id` to template source, `{{placeholders}}`) that the
   * model may render with `use="id"`. Combine with `data` for fully deterministic UI.
   */
  templates?: Record<string, string>;
  /** Per-request recovery limits, component schemas and diagnostics. */
  flowParser?: import("../parser/index.js").FlowParserOptions;
  /** Use the 12 built-in components (stat-grid, steps, timeline, compare, hero, ...). Default `true`. */
  builtins?: boolean;
  /** Teach meaning marks in prose (`:good[+12%]`, `:warn[...]`, `:bad[...]`); turn on only when your Markdown shows them. Default false. */
  toneMarks?: boolean;
  /** Teach the Lucide icon catalogue. Default `true`. */
  icons?: boolean;
  /**
   * End answers with clickable follow-up chips. Requires handling
   * `onAction({action: "ask"})` on the client. Default `false`.
   */
  followUps?: boolean;
  /**
   * Web search for the default research stage. When set, questions about how real
   * things work are researched first and a sourced brief is added to the prompt. Try
   * `wikipediaSearch()` (keyless) or wrap Brave / Tavily / Bing in a function.
   */
  search?: SearchFn;
  /** Tune the research stage (query count, result count, brief size). Ignored without `search`. */
  /**
   * Research settings, or false to switch it off. `generateText` here is the model that writes the research brief: pass a fast one
   * (the brief only condenses snippets); without it the brief uses the main `generateText`.
   */
  research?: Omit<ResearchOptions, "search"> | false;
  /**
   * Specialist agents. A manager picks the ones the question needs and they run in
   * dependency order (parallel where possible); their output is merged into the prompt.
   * `defaultSwarm` / `researcherAgent` / `modelerAgent` are ready-made.
   */
  agents?: Agent[];
  /**
   * The design director (an enhancer): before the writer builds a flat interface, one short model call designs it (job, hero, layout,
   * how each piece of data is drawn, the tonal moment, interaction, craft details, what to avoid). The brief joins the writer's
   * instructions. Runs while the intent is decided, is skipped for text, 3D and quizzes, and is never fatal. Needs `generateText`
   * (or pass `{ generateText }` to design with a different model). Default false.
   */
  designer?: boolean | { generateText?: GenerateText; timeoutMs?: number };
  /**
   * Replace the whole middle. The default is: research (if `search`) then your agents
   * (if any). Each stage can read the director's plan and add context to the prompt.
   */
  pipeline?: PipelineStage[];
  /**
   * Your product's own instructions (tone, brand, domain rules). Appended to the
   * prompt as PROJECT RULES and always applied, on top of the director's gating.
   */
  instructions?: string;
  /** Extend components, icons, CSS and prompt rules as data (see `definePlugin`). */
  plugins?: NetraPlugin[];
  /** Optional model-backed text generator for automatic classification. */
  generateText?: GenerateText;
  /** Optional fully custom classifier. Overrides `generateText` classification. */
  classify?: ClassifyRequestHandler;

  /** Overrides the base system prompt prepended to every generation. */
  system?: string;
  /** Overrides the markdown-mode system prompt. */
  markdownSystemPrompt?: string;
  /** Overrides the html-artifact-mode system prompt. */
  htmlSystemPrompt?: string;

  /** Visual hints injected into the HTML generation prompt. */
  styleProfile?: ArtifactStyleProfile;
  /** Host theme injected into the prompt so artifacts match the site exactly. */
  theme?: ArtifactTheme;
  /**
   * A named look (built-in id such as `"midnight"`, or a custom
   * {@link StylePreset}). Explicit `styleProfile` / `theme` fields override the
   * preset. Unlike a bare `theme`, an explicitly chosen preset also styles
   * standalone artifacts, because the user asked for that look.
   */
  stylePreset?: StylePresetId | StylePreset;
  /**
   * Teach the model the pre-styled `nx-*` UI kit (see `styles/primitives`) so it
   * can write less CSS. Default `false` (opt-in): the kit itself always works in
   * the preview, but how readily a model adopts it varies by model, so measure
   * it with yours before relying on it.
   */
  primitives?: boolean;
  /**
   * How artifacts are presented. `seamless` tells the model to emit a
   * transparent, chromeless document so it blends inline in the host UI.
   * Defaults to `card`.
   */
  presentation?: ArtifactPresentation;

  allowForms?: boolean;
  allowScripts?: boolean;
  allowInlineStyles?: boolean;
  allowStyleTags?: boolean;
  allowSvg?: boolean;
  allowExternalFonts?: boolean;
  allowVideoEmbeds?: boolean;
  allowModuleImports?: boolean;
  /**
   * Generate single-file three.js games. Switches the HTML prompt to the game
   * builder and implies `allowModuleImports` (pinned-CDN importmap + module
   * script) so the game actually loads and runs in the isolated frame.
   */
  game?: boolean;

  temperature?: number;

  /**
   * How often (ms) to emit an `artifact_snapshot` while streaming.
   * `"auto"` (default) adapts to document size: fast paints for small documents,
   * a gentler cadence for large ones, with a guaranteed trailing snapshot, so a
   * long generation never re-sanitizes the whole document on every token.
   * `0` emits a snapshot for every renderable delta.
   */
  snapshotIntervalMs?: number | "auto";

  /** AbortSignal forwarded to the model calls. */
  abortSignal?: AbortSignal;
}

/** Internal, fully-resolved configuration used by the stream builders. */
export interface ResolvedServerConfig {
  query?: string;
  messages: CoreMessage[];
  generateTextStream: GenerateTextStream;
  mode: ArtifactModeOption;
  generateText?: GenerateText;
  classify?: ClassifyRequestHandler;
  system?: string;
  markdownSystemPrompt: string;
  htmlSystemPrompt: string;
  htmlSystemPromptOverride?: string;
  /** System prompt for `flow` mode. */
  flowSystemPrompt: string;
  /** Inputs of the flow prompt, so it can be rebuilt per answer from the director's plan. */
  flowPromptOptions: FlowPromptOptions;
  /** Resolved middle: stages that run between the director and the model. */
  pipeline: PipelineStage[];
  hasSearch: boolean;
  preferences?: UserPreferences;
  /** System prompt for the visual-only reconciliation pass. */
  flowVisualPrompt: string;
  visuals: FlowVisuals;
  ensureVisual: boolean;
  planner?: Planner;
  smartIntent: boolean;
  review: false | ReviewOptions;
  review3d?: number;
  retryEdits: boolean;
  parallelScene?: boolean;
  scene3d: boolean;
  referenceImages?: boolean;
  data?: unknown;
  scenes?: Record<string, unknown>;
  visualSources?: Record<string, unknown>;
  /** Host and plugin templates (built-ins are added by the stream when `builtins`). */
  templates?: Record<string, string>;
  /** Per-request recovery limits, component schemas and diagnostics. */
  flowParser?: import("../parser/index.js").FlowParserOptions;
  /** Icon sets from this request's plugins (rendered in this request only). */
  iconSets?: Record<string, import("../icons/registry.js").IconSet>;
  /** Registered with the registry as `use="..."` components. */
  builtins: boolean;
  styleProfile?: ArtifactStyleProfile;
  theme?: ArtifactTheme;
  presentation?: ArtifactPresentation;
  /** True when the caller picked a preset: style applies to standalone artifacts too. */
  explicitStyle: boolean;
  /** Include the `nx-*` primitives rule in generated prompts. */
  primitives: boolean;
  /** Generate single-file three.js games (implies allowModuleImports). */
  game?: boolean;
  sanitize: {
    allowForms: boolean;
    allowScripts: boolean;
    allowInlineStyles: boolean;
    allowStyleTags: boolean;
    allowSvg: boolean;
    allowExternalFonts: boolean;
    allowVideoEmbeds: boolean;
    allowModuleImports: boolean;
  };
  temperature?: number;
  snapshotIntervalMs: number | "auto";
  abortSignal?: AbortSignal;
}
