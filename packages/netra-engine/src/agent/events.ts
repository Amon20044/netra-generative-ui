import type { ArtifactStreamEvent } from "../types/stream.js";

/**
 * The run event contract. Every agent, tool and DAG node reports through ONE envelope, so the UI never parses free-form agent text.
 *
 *   control plane    the director/manager decides what happens next        -> `execution`, `control`
 *   execution plane  stages, specialists and tools do the work             -> `execution`, `artifacts`
 *   experience plane narration and the live workspace show what is true    -> `narration`
 */
export type RunChannel = "narration" | "execution" | "artifacts" | "control";

export const RUN_CHANNELS: readonly RunChannel[] = ["narration", "execution", "artifacts", "control"];

export interface RunEventSource {
  /** The manager that owns the run (`manager_root` by default). */
  manager_id: string;
  /** The swarm (pipeline stage) the event belongs to, e.g. `research` or `swarm`. */
  swarm_id?: string;
  /** The agent or specialist that produced it. */
  agent_id?: string;
  /** The DAG node / task it belongs to. */
  task_id?: string;
}

/** Fields every payload may carry. Everything else is specific to `type`. */
export interface RunPayloadBase {
  /** `user` is shown by default; `debug` appears only in the technical inspector. */
  visibility?: "user" | "debug";
  /** One human-readable line for this event. */
  summary?: string;
  /** The original protocol event, for events a client must replay to rebuild the answer (artifacts, messages, usage). */
  legacy?: ArtifactStreamEvent;
  [key: string]: unknown;
}

export interface RunEvent<P extends RunPayloadBase = RunPayloadBase> {
  event_id: string;
  run_id: string;
  /** Monotonic per run, assigned when the event is persisted. Replay with `after=<last seq>`. */
  seq: number;
  timestamp: string;
  type: string;
  channel: RunChannel;
  source: RunEventSource;
  payload: P;
}

/** An event before it is persisted: the log adds `event_id`, `run_id`, `seq` and `timestamp`. */
export type RunEventDraft<P extends RunPayloadBase = RunPayloadBase> = Pick<RunEvent<P>, "type" | "channel" | "source" | "payload">;

/** Every event type the package emits. Hosts may add their own (`custom.*`). */
export const RUN_EVENT_TYPES = {
  // execution
  "run.started": "A run began.",
  "mode.selected": "The answer shape was chosen (flow, markdown, artifact...).",
  "plan.created": "The director's plan: medium, visual, motion, features.",
  "agent.started": "A stage or specialist started.",
  "agent.completed": "A stage or specialist finished.",
  "agent.failed": "A stage or specialist failed or timed out (the answer continues).",
  "graph.updated": "The DAG changed: a node changed state or an edge appeared.",
  "tool.started": "A tool call passed validation and began.",
  "tool.completed": "A tool call returned.",
  "tool.failed": "A tool call failed after its retries.",
  "tool.cached": "A tool call was answered from the cache.",
  "tool.denied": "A tool call was refused (authorization, rate limit, schema, approval).",
  "review.completed": "The repair harness' verdict for the answer.",
  "usage.reported": "What the answer cost.",
  "template.defined": "A reusable component became available.",
  // artifacts
  "message.started": "The prose of the answer began.",
  "message.delta": "More prose.",
  "message.completed": "The prose is complete.",
  "artifact.started": "A visual began.",
  "artifact.delta": "More of a visual's source.",
  "artifact.snapshot": "A renderable snapshot of a visual.",
  "artifact.completed": "A visual is complete.",
  "artifact.replaced": "A visual was corrected in place (repair, edit).",
  "artifact.removed": "A visual was removed (broken beyond repair, or deleted by an edit).",
  "scene.build": "A step of a live 3D build.",
  // narration
  "narration.message": "The manager's user-facing sentence about a real event.",
  // control
  "approval.requested": "A sensitive action waits for the user.",
  "approval.resolved": "The user (or the timeout) decided.",
  "run.warning": "A recoverable problem.",
  "run.failed": "The run ended with an unrecoverable error.",
  "run.cancelled": "The run was cancelled.",
  "run.completed": "The run finished.",
} as const;

export type RunEventType = keyof typeof RUN_EVENT_TYPES;

/** Events that end a run. After one of these, no more events arrive for the run. */
export const TERMINAL_RUN_EVENTS: ReadonlySet<string> = new Set(["run.completed", "run.failed", "run.cancelled"]);

export const isTerminalRunEvent = (e: Pick<RunEvent, "type">): boolean => TERMINAL_RUN_EVENTS.has(e.type);

/** Runtime guard for a decoded frame. */
export function isRunEvent(value: unknown): value is RunEvent {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<RunEvent>;
  return typeof v.run_id === "string" && typeof v.seq === "number" && typeof v.type === "string"
    && typeof v.channel === "string" && (RUN_CHANNELS as readonly string[]).includes(v.channel)
    && typeof v.payload === "object" && v.payload !== null && typeof v.source === "object" && v.source !== null;
}

/** The SSE `event:` name of a run frame. Legacy frames use `artifact`. */
export const RUN_SSE_EVENT_NAME = "run";
/** Response header that tells a client which wire format the body uses. */
export const RUN_PROTOCOL_HEADER = "x-netra-protocol";
export const RUN_ID_HEADER = "x-netra-run";

/** One SSE frame. `id` is the seq, so a browser `EventSource` sends `Last-Event-ID` on reconnect. */
export const encodeRunEvent = (e: RunEvent): string => `id: ${e.seq}\nevent: ${RUN_SSE_EVENT_NAME}\ndata: ${JSON.stringify(e)}\n\n`;

/** Incremental decoder for run frames (the sibling of `SseDecoder`). */
export class RunSseDecoder {
  private buffer = "";

  push(chunk: string): RunEvent[] {
    this.buffer += chunk;
    const out: RunEvent[] = [];
    for (;;) {
      const m = /\r?\n\r?\n/.exec(this.buffer);
      if (!m) break;
      const frame = this.buffer.slice(0, m.index);
      this.buffer = this.buffer.slice(m.index + m[0].length);
      const parsed = parseFrame(frame);
      if (parsed) out.push(parsed);
    }
    return out;
  }

  flush(): RunEvent[] {
    const rest = this.buffer.trim();
    this.buffer = "";
    const parsed = rest ? parseFrame(rest) : null;
    return parsed ? [parsed] : [];
  }
}

function parseFrame(frame: string): RunEvent | null {
  const data: string[] = [];
  for (const line of frame.split(/\r?\n/)) if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
  if (!data.length) return null;
  try {
    const parsed: unknown = JSON.parse(data.join("\n"));
    return isRunEvent(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
