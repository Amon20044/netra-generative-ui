import type { HtmlArtifact, ArtifactPresentation, ArtifactTheme } from "./artifact.js";
import type { ArtifactMode, ReviewFindingInfo } from "./stream.js";
import type { ResponsePlan } from "../planner/plan.js";
import type { RunState } from "../agent/state.js";
import type { RunCommand } from "../agent/run.js";

export type ChatRole = "user" | "assistant" | "system";

/**
 * One ordered piece of a `flow` answer: a run of Markdown, or an inline
 * generative-UI block (resolved through `artifacts[artifactId]`).
 */
export type MessagePart =
  | { type: "text"; text: string }
  | { type: "ui"; artifactId: string; title?: string };

/** A single chat message tracked by the client hook. */
export interface ChatMessage {
  id: string;
  role: ChatRole;
  /** Markdown text of the message (visual blocks are not included). */
  content: string;
  /**
   * Present on `flow` answers: text and visuals in the exact order they were
   * streamed. When absent, render `content` and then `artifactId` (legacy modes).
   */
  parts?: MessagePart[];
  /** Present on assistant messages once the mode is known. */
  mode?: ArtifactMode;
  /** Links an assistant message to the artifact it produced. */
  artifactId?: string;
  /** The agents that produced this answer (intent, research, composer, builder, reviewer, repairer), with timings. */
  stages?: StageInfo[];
  /** The live workspace of this answer (manager narration, DAG, tool calls, approvals); present when the endpoint speaks the run protocol. */
  run?: RunState;
  /** What this answer cost (when the host meters it): dollars at list price, plan allowance, tokens, model calls. */
  usage?: { usd: number; allowance?: number; inputTokens?: number; cachedTokens?: number; contextTokens?: number; outputTokens?: number; calls?: number; model?: string; fallback?: { model: string; resetAt?: number }; ms?: number };
  /** Set when this answer ended early (an error, a stalled model, a dropped connection). Hosts show it with a retry; saved with the chat. */
  error?: { message: string; code?: string };
}

/** Overall status of the streaming connection. */
export type ArtifactStreamStatus =
  | "idle"
  | "submitted"
  | "streaming"
  | "done"
  | "error";

/** A pipeline stage as seen by the client. */
export interface StageInfo {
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
  /** Ids of steps this one waited for (DAG edges). */
  needs?: string[];
  /** When this step was first seen by the client (ms since epoch): drives the live "working for…" timer. */
  at?: number;
}

export interface UseArtifactStreamOptions {
  /** SSE endpoint that returns the `ArtifactStreamEvent` protocol. */
  endpoint: string;
  /** Milliseconds without any new event before `quiet` turns on. Default 20000. */
  quietAfterMs?: number;
  /** Milliseconds without a single byte (keep-alives count) before the connection is treated as dead and resumed. Default 45000. */
  idleTimeoutMs?: number;
  /** Give up when no real event arrives for this long even though keep-alives still flow (a stuck answer). Default 200000 ms. */
  stallTimeoutMs?: number;
  /** Extra fields merged into the POST body alongside `messages`. */
  body?: Record<string, unknown>;
  /** Extra request headers. */
  headers?: Record<string, string>;
  /** Initial messages to seed the conversation. */
  initialMessages?: ChatMessage[];
  /** The visuals those messages refer to (restore a saved conversation exactly: same ids, same html, same component data). */
  initialArtifacts?: Record<string, HtmlArtifact>;
  /** Called whenever a fatal error event or transport error occurs. */
  onError?: (error: Error) => void;
  /**
   * The visual review loop: after an answer, each custom visual is rendered in a hidden browser frame, checked (errors, overflow, dead controls,
   * unreadable text, nothing moving) and, when something is wrong, rewritten by the model and re-checked: v1, v2, v3, keeping the best version.
   * Off unless you pass an endpoint (see `createReviewResponse`).
   */
  visualReview?: VisualReviewOptions | false;
  /**
   * Endpoint for the run protocol's control plane (same URL shape as the server's `createRunRoute`): `GET ?id=<run>&after=<seq>` resumes a
   * dropped stream, `POST {id, command}` cancels a run or answers an approval. Without it, a drop ends the answer and commands are unavailable.
   */
  runEndpoint?: string;
  /**
   * Keep the components the model designs on this device and offer the relevant ones back with each message (as `templates`), across
   * sessions, so a design is made once and reused. `true` uses the default library (localStorage); pass your own to share or configure it.
   */
  componentLibrary?: boolean | import("../client/componentLibrary.js").ComponentLibrary;
  /**
   * Canvases by pointer. For each scene or visual the request would carry, return the reference under which the host has already stored
   * that exact content (for example its SHA-256 in object storage); the request then sends `canvasRefs: { id: ref }` instead of the content,
   * and the server loads it. Return nothing to send the content inline. If the server answers 409 `{ code: "canvas_missing" }`, the hook
   * resends once with everything inline, so a stale pointer never loses an edit.
   */
  canvasRef?: (id: string, artifact: HtmlArtifact) => string | null | undefined;
}

/** The visual review loop's state for one artifact. */
export interface VisualReviewState {
  /** 1-based version being shown (v1 = as generated). */
  version: number;
  state: "checking" | "fixing" | "judging" | "clean" | "improved" | "kept";
  /** 2D visuals: what each pass of the enhancement loop did, in order. */
  passes?: import("../client/polishLoop.js").PolishPass[];
  /** The reviewer's own 0-100 for the last version it looked at. */
  rating?: number;
  /** The first draft, when a better version replaced it (so a host can offer a before/after). */
  original?: string;
  /** What the last browser check found. */
  issues: Array<{ rule: string; severity: "error" | "warn" | "info"; message: string }>;
  /** For 3D scenes: small screenshots from several sides (PNG data URLs). */
  thumbs?: string[];
}

export interface VisualReviewOptions {
  /** Your review route (POST { html, issues, query, iteration } -> { html }). See `createReviewResponse`. */
  endpoint: string;
  /** Extra headers (e.g. the model key headers your chat route needs). */
  headers?: Record<string, string>;
  /** Also check 3D scenes from several sides (pixels: blank, cropped, tiny, flat). Default true. */
  check3d?: boolean;
  /** Repair rounds after the first version (default 3: up to v4). Each round re-checks in the browser and stops early once clean. */
  maxIterations?: number;
  /**
   * 2D visuals: look at pictures, improve the design, test every control state and compare blind before replacing anything. Default true.
   * `false` only repairs what the basic probe finds.
   */
  design?: boolean;
  /** Called when a visual's review ends (telemetry, benchmarks). */
  onReviewed?: (r: { artifactId: string; query: string; state: string; version: number; passes: import("../client/polishLoop.js").PolishPass[] }) => void;
  /** How the visible card builds its document, so the hidden browser sees the same thing. */
  build?: import("../iframe/iframeSrcDoc.js").BuildSrcDocOptions;
  /** CSS colour of the surface the visuals sit on (for contrast checks). Default dark. */
  background?: string;
}

export interface UseArtifactStreamReturn {
  /** Visual review per artifact id (only for artifacts that were checked). */
  reviews: Record<string, VisualReviewState>;
  messages: ChatMessage[];
  artifacts: Record<string, HtmlArtifact>;
  status: ArtifactStreamStatus;
  /**
   * True while streaming when nothing new has arrived for `quietAfterMs` (default 20 s): the model is slow or a long step is running.
   * Show a calm "still working" note with Stop; the stream itself gives up on a dead connection and reports a resumable error.
   */
  quiet: boolean;
  mode: ArtifactMode | null;
  error: Error | null;
  /**
   * Append a user message and start streaming the assistant response.
   * `bodyOverrides` are merged into the POST body for this request only —
   * used by starter prompts to request a specific mode/flags (e.g. `game`).
   */
  sendMessage: (
    text: string,
    bodyOverrides?: Record<string, unknown>,
  ) => Promise<void>;
  /**
   * Resend the last message after a failure. Rewinds the conversation to just
   * before the failed turn first, so history stays consistent. No-op while a
   * request is in flight or before the first send.
   */
  retry: () => Promise<void>;
  /** The director's decision for the current / latest answer (flow mode). */
  plan: ResponsePlan | null;
  /** What the reviewer found in the current / latest answer and what it did about it. */
  review: { findings: ReviewFindingInfo[]; fixed: number; removed: number; by: "rules" | "model" } | null;
  /** Pipeline progress for the current answer (research, agents): show "Researching..." and the sources. */
  stages: StageInfo[];
  /** Components known to this chat (host-defined and model-designed): id to source. */
  templates: Record<string, string>;
  /**
   * Render a known component with new JSON and append it to the chat, with no
   * model call. The "copy / repeat" operation. Returns the new artifact id, or
   * null if the template is unknown.
   */
  instantiate: (templateId: string, data: unknown, options?: { title?: string }) => string | null;
  /** Re-render a template-backed visual in place with new data (deterministic). */
  rerender: (artifactId: string, data: unknown) => boolean;
  /** Abort any in-flight stream and clear all state. */
  reset: () => void;
  /** Abort the in-flight stream without clearing history. */
  stop: () => void;
  /** The live workspace of the current / latest answer (null before the first run-protocol answer). */
  run: RunState | null;
  /** Tell the running agent something: cancel it on the server (stops model and tool calls), approve or reject a pending action. Needs `runEndpoint`. */
  runCommand: (command: RunCommand) => Promise<boolean>;
}

export type CardVariant = "plain" | "glass" | "elevated" | "minimal";
export type CardDensity = "compact" | "comfortable" | "spacious";
export type CardRadius = "md" | "xl" | "2xl" | "3xl";
export type CardShadow = "none" | "soft" | "medium";
export type ArtifactTab = "preview" | "code";

export type PreviewFallbackMode =
  | "last-valid-snapshot"
  | "static-error"
  | "raw-html";

/** Per-iframe rendering options for {@link HtmlArtifactPreview}. */
export interface HtmlArtifactPreviewOptions {
  /** Explicit sandbox attribute. Overrides the allow* flags if provided. */
  sandbox?: string;
  allowForms?: boolean;
  /** Keep inline scripts and use an isolated `allow-scripts` iframe sandbox. Default false. */
  allowScripts?: boolean;
  allowInlineStyles?: boolean;
  allowStyleTags?: boolean;
  allowSvg?: boolean;
  allowExternalFonts?: boolean;
  allowVideoEmbeds?: boolean;
  /** Keep trusted, version-pinned `<script type="importmap">` for ESM games (e.g. three.js). Default false. */
  allowModuleImports?: boolean;
  /** Run the sanitizer before writing srcDoc. Default true. */
  sanitize?: boolean;
  /** Remove iframe chrome so it blends into the card. Default true. */
  seamless?: boolean;
  minHeight?: number;
  maxHeight?: number;
  /** Auto-size the iframe to its content height. Default true. */
  autoResize?: boolean;
  /**
   * Minimum interval (ms) between streamed repaints — a throttle, not a
   * trailing debounce, so a continuous stream still renders steadily. Paints
   * are also aligned to an animation frame. `0` means "every frame" (~60fps).
   * Default 32 (~30fps).
   */
  debounceMs?: number;
  fallbackMode?: PreviewFallbackMode;
}

/**
 * An interaction inside a visual (`data-nx-action="ask" | "emit"`, or `NX.emit`).
 * `ask` carries `payload.text`: send it as the next user message. Anything else is
 * yours: call an API, then `rerender(artifactId, newData)`.
 */
export interface ArtifactAction {
  artifactId?: string;
  action: string;
  payload: Record<string, unknown>;
}

export interface HtmlArtifactCardProps {
  artifact: HtmlArtifact;
  /** Called when the visual reports an interaction (see {@link ArtifactAction}). */
  onAction?: (action: ArtifactAction) => void;
  variant?: CardVariant;
  density?: CardDensity;
  radius?: CardRadius;
  shadow?: CardShadow;
  showToolbar?: boolean;
  /**
   * Which hover actions a seamless (inline) visual shows. `auto` (default): none for generative UI, and only an expand button for a 3D scene
   * (so it can escape its card). `all`: re-run, copy, PDF and expand. `expand`: only expand. `none`.
   */
  seamlessActions?: "auto" | "all" | "expand" | "none";
  defaultTab?: ArtifactTab;
  allowFullscreen?: boolean;
  allowCopy?: boolean;
  allowDownload?: boolean;
  /** Show the "Download PDF" action (native print-to-PDF). Default true. */
  allowPdf?: boolean;
  /**
   * `card` (default) renders a framed, windowed iframe with a toolbar.
   * `seamless` renders a chromeless, transparent iframe inline ("camouflage").
   */
  presentation?: ArtifactPresentation;
  /** Host theme injected into the iframe so the artifact matches the site. */
  theme?: ArtifactTheme;
  previewOptions?: HtmlArtifactPreviewOptions;
  className?: string;
}
