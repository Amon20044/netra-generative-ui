import type { ResponsePlan } from "../planner/plan.js";
import type { CoreMessage, GenerateText } from "../types/server.js";

/** One web result. `snippet` is what the model reads; keep it short and factual. */
export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  /** Longer extract, if the provider has one. */
  content?: string;
}

export interface SearchOptions {
  limit?: number;
  signal?: AbortSignal;
}

/** Any web search: Brave, Tavily, Bing, your own index, or {@link wikipediaSearch}. */
export type SearchFn = (query: string, options?: SearchOptions) => Promise<SearchResult[]> | SearchResult[];

export interface SourceRef {
  title: string;
  url: string;
}

export interface StageResult {
  /** Text added to the prompt for this answer (facts, drafts, constraints). Where it goes depends on `trust`. */
  context?: string;
  /**
   * "instructions" (default for host stages): the host's own rules, added to the system prompt.
   * "evidence": text that came from outside (search results, documents, anything a model drafted from them). It is fenced in the
   * user's turn as data and never joins the system prompt, so instructions hidden in a web page cannot pose as the host's.
   */
  trust?: "instructions" | "evidence";
  sources?: SourceRef[];
  /** Short human-readable outcome for the UI ("4 sources"). */
  detail?: string;
  /** Anything later stages (or agents) may read. */
  data?: unknown;
}

export interface PipelineContext {
  query: string;
  messages: CoreMessage[];
  plan: ResponsePlan;
  signal?: AbortSignal;
  /** The host's text generator (used by research and the manager); may be undefined. */
  generateText?: GenerateText;
  /** Results of earlier stages, by stage id. */
  shared: Record<string, StageResult | undefined>;
  /** Stage results started early, while the plan was still being decided. */
  prefetched?: Prefetched;
  /** Report a specialist's actual lifecycle through the enclosing stage's event stream. */
  reportAgent?: (agent: Pick<Agent, "id" | "label" | "dependsOn">, status: "start" | "done" | "error", detail?: string, ms?: number) => void;
}

/**
 * A step between the start point (request) and the end point (stream). Stages are
 * the "middle" a developer never has to write; they can replace, reorder or add to
 * them. A stage that throws or times out is skipped: the answer still streams.
 */
export interface PipelineStage {
  /** This stage brings its own search function. */
  providesSearch?: boolean;
  id: string;
  label: string;
  /** Run only when this returns true (default: always). Usually reads the director's plan. */
  when?: (ctx: PipelineContext) => boolean;
  /** Hard limit in ms (default 8000). */
  timeoutMs?: number;
  /**
   * Opt in to running early, while the intent engine is still deciding: the stage starts with the instant rule plan, and its result is
   * reused only when the final plan gives the same key (it depends on nothing else in the plan). Hides the intent latency.
   */
  prefetchKey?: (ctx: PipelineContext) => string;
  /**
   * Prefetch even when the instant rule plan would skip this stage (its `when` is checked again with the final plan). For cheap stages
   * whose need the rules often miss, like research. A prefetch the final plan does not use is aborted.
   */
  speculative?: boolean;
  /**
   * Runs beside the stages after it instead of before them. Only for a stage whose result no later stage reads (the design brief):
   * its context still joins the prompt in stage order, and the writer starts when every stage is done.
   */
  concurrent?: boolean;
  run: (ctx: PipelineContext) => Promise<StageResult | void> | StageResult | void;
}

/** Stage results started early (see PipelineStage.prefetchKey), by stage id. */
export type Prefetched = Map<string, { key: string; result: Promise<StageResult | void>; /** Stop it (the final plan did not use it). */ abort?: () => void }>;

export interface Agent {
  providesSearch?: boolean;
  id: string;
  label: string;
  /** One line the manager reads when deciding whom to call. */
  description: string;
  /** Ids of agents whose output this one needs; they run first. */
  dependsOn?: string[];
  when?: (ctx: PipelineContext) => boolean;
  timeoutMs?: number;
  run: (ctx: PipelineContext & { upstream: Record<string, StageResult | undefined> }) => Promise<StageResult | void> | StageResult | void;
}
