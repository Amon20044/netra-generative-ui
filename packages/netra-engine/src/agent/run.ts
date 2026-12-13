import { SseDecoder } from "../stream/decoder.js";
import { encodeSseComment } from "../stream/encoder.js";
import { SSE_HEADERS } from "../core/createArtifactResponse.js";
import { encodeRunEvent, isTerminalRunEvent, RUN_ID_HEADER, RUN_PROTOCOL_HEADER, type RunEvent, type RunEventDraft } from "./events.js";
import type { EventLog } from "./log.js";
import { RunProjector, type NarrationOptions } from "./project.js";
import type { ApprovalRequest, ToolEventInfo } from "./gateway.js";

export type RunCommand =
  | { type: "cancel"; reason?: string }
  | { type: "approve"; callId: string }
  | { type: "reject"; callId: string };

export interface RunRegistryOptions {
  log: EventLog;
  managerId?: string;
  narration?: NarrationOptions | false;
  graph?: boolean;
  /**
   * Keep generating after the client disconnects (the run can be resumed with `after=<seq>` or read later). Default false: a disconnect
   * cancels the run, which is what a serverless request expects. Detached runs need a host that lets work outlive the request
   * (a Node server, a Durable Object, `waitUntil`).
   */
  detached?: boolean;
  /** How long an approval waits before it expires and the action is skipped (ms). Default 120000. */
  approvalTimeoutMs?: number;
  /** Seconds-level keep-alive comment so proxies keep the stream open (ms, 0 = off). Default 15000. */
  keepAliveMs?: number;
  /**
   * End the run with `run.failed` when the answer stream produces no event for this long (keep-alive comments do not count), and abort
   * its models and tools. Guarantees every run reaches an end state even if a model or tool hangs. ms, 0 = off. Default 150000.
   */
  progressTimeoutMs?: number;
  /** Hard ceiling on one run's wall-clock time, after which it ends with `run.failed` (ms, 0 = off). Default 600000 (10 minutes). */
  maxRunMs?: number;
}

const TIMEOUT = Symbol("timeout");
async function readUntil<T>(reader: ReadableStreamDefaultReader<T>, ms: number): Promise<ReadableStreamReadResult<T> | typeof TIMEOUT> {
  if (!Number.isFinite(ms)) return reader.read();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([reader.read(), new Promise<typeof TIMEOUT>((resolve) => { timer = setTimeout(() => resolve(TIMEOUT), Math.max(0, ms)); })]);
  } finally {
    clearTimeout(timer);
  }
}

interface PendingApproval {
  tool: string;
  resolve: (ok: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

const newRunId = (): string => {
  const g = globalThis as { crypto?: { randomUUID?: () => string } };
  const raw = g.crypto?.randomUUID ? g.crypto.randomUUID().replace(/-/g, "") : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `run_${raw.slice(0, 24)}`;
};

/** One run: owns the event stream of an answer, its cancellation and its approvals. Created by {@link RunRegistry.start}. */
export class Run {
  readonly signal: AbortSignal;
  readonly projector: RunProjector;
  private readonly controller = new AbortController();
  private chain: Promise<void> = Promise.resolve();
  private closed = false;
  private reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  private readonly approvals = new Map<string, PendingApproval>();
  private pump: Promise<void> | undefined;

  constructor(
    readonly id: string,
    private readonly registry: RunRegistry,
    readonly owner: string | undefined,
    external?: AbortSignal,
    /** Survives its origin's disconnect (undefined = the registry's setting). */
    readonly detached?: boolean,
  ) {
    this.projector = new RunProjector({ managerId: registry.options.managerId, narration: registry.options.narration, graph: registry.options.graph });
    this.signal = this.controller.signal;
    if (external) {
      if (external.aborted) this.controller.abort(external.reason);
      else external.addEventListener("abort", () => this.cancel("The request was cancelled"), { once: true });
    }
  }

  get done(): boolean { return this.closed; }

  /** Persist events in order, then they are broadcast to every subscriber. After the run ended, events are dropped. */
  emit(drafts: RunEventDraft[]): Promise<void> {
    if (!drafts.length) return this.chain;
    this.chain = this.chain.then(async () => {
      for (const d of drafts) {
        if (this.closed) return;
        const e = await this.registry.log.append(this.id, d);
        if (isTerminalRunEvent(e)) this.finish();
      }
    }).catch(() => undefined);
    return this.chain;
  }

  /** The gateway's sink: tool events become run events. */
  toolEvent = (info: ToolEventInfo): void => { void this.emit(this.projector.tool(info)); };

  /** The gateway's approval handler: asks the user through the event stream and waits for `approve`/`reject` (or the timeout). */
  requestApproval = (req: ApprovalRequest): Promise<boolean> => {
    if (this.closed || this.signal.aborted) return Promise.resolve(false);
    const timeoutMs = this.registry.options.approvalTimeoutMs ?? 120_000;
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => this.resolveApproval(req.callId, "expired"), timeoutMs);
      this.approvals.set(req.callId, { tool: req.tool, resolve, timer });
      void this.emit(this.projector.approvalRequested({ callId: req.callId, tool: req.tool, summary: req.summary, expiresAt: new Date(Date.now() + timeoutMs).toISOString() }));
    });
  };

  resolveApproval(callId: string, decision: "approved" | "rejected" | "expired", by?: string): boolean {
    const p = this.approvals.get(callId);
    if (!p) return false;
    this.approvals.delete(callId);
    clearTimeout(p.timer);
    void this.emit(this.projector.approvalResolved({ callId, tool: p.tool, decision, by }));
    p.resolve(decision === "approved");
    return true;
  }

  /** Stop the run: abort every model and tool call, reject pending approvals, end the stream with `run.cancelled`. */
  cancel(reason = "Cancelled"): void {
    if (this.closed || this.signal.aborted) return;
    this.controller.abort(new Error(reason));
    for (const id of [...this.approvals.keys()]) this.resolveApproval(id, "rejected", "cancel");
    // The pump emits the terminal event once the answer stream stops; if nothing is attached, end it here.
    if (this.reader) void this.reader.cancel().catch(() => undefined);
    else void this.emit(this.projector.cancelled(reason));
  }

  /**
   * Feed the answer stream (the standard SSE of `createArtifactStreamResponse`) into the run: every event is projected, persisted, then
   * broadcast. Returns immediately; the pump runs until the answer ends. Cancelling the run cancels the read.
   */
  attach(response: Response): void {
    if (this.pump) return;
    this.pump = (async () => {
      await this.emit(this.projector.started());
      let ended = false;
      let stalled: string | undefined;
      const ro = this.registry.options;
      const idleLimit = ro.progressTimeoutMs ?? 150_000, totalLimit = ro.maxRunMs ?? 600_000;
      const startedAt = Date.now();
      let heardAt = startedAt;
      try {
        if (!response.body) throw new Error("The answer stream had no body");
        const reader = response.body.getReader();
        this.reader = reader;
        const text = new TextDecoder();
        const frames = new SseDecoder();
        for (;;) {
          const now = Date.now();
          const wait = Math.min(idleLimit > 0 ? heardAt + idleLimit - now : Infinity, totalLimit > 0 ? startedAt + totalLimit - now : Infinity);
          const result = await readUntil(reader, wait);
          if (result === TIMEOUT) {
            // Nothing but silence (or the run is simply too long): end it honestly and stop the work behind it.
            stalled = totalLimit > 0 && Date.now() - startedAt >= totalLimit
              ? "This answer took too long, so it was stopped. Try again, or ask for a smaller piece first."
              : "This answer stopped making progress, so it was stopped. Please try again.";
            this.controller.abort(new Error(stalled));
            for (const id of [...this.approvals.keys()]) this.resolveApproval(id, "rejected", "cancel");
            await reader.cancel().catch(() => undefined);
            break;
          }
          const { done, value } = result;
          const events = frames.push(text.decode(value ?? new Uint8Array(), { stream: !done }));
          if (done) events.push(...frames.flush());
          if (events.length) heardAt = Date.now();
          for (const ev of events) {
            await this.emit(this.projector.project(ev));
            if (ev.type === "done" || (ev.type === "error" && !ev.recoverable)) ended = true;
          }
          if (done) break;
        }
      } catch (error) {
        if (!this.signal.aborted) await this.emit(this.projector.failed(error instanceof Error ? error.message : String(error)));
      } finally {
        if (!this.closed) {
          if (stalled) await this.emit(this.projector.failed(stalled));
          else if (this.signal.aborted) await this.emit(this.projector.cancelled(this.signal.reason instanceof Error ? this.signal.reason.message : undefined));
          else if (!ended) await this.emit(this.projector.failed("The answer stream ended before it finished"));
          else await this.emit(this.projector.failed("The answer ended without a result"));
        }
        this.finish();
      }
    })();
  }

  /**
   * The run as an SSE `Response` (run protocol). Replays everything after `afterSeq` from the log, then follows live events until the run ends.
   * `origin` is the request that started the run: when it disconnects, a non-detached run is cancelled. A resume or replay never cancels.
   */
  stream(afterSeq = 0, options: { origin?: boolean; init?: ResponseInit } = {}): Response {
    const { log, options: ro } = this.registry;
    const enc = new TextEncoder();
    let unsubscribe: (() => void) | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    let cleaned = false;
    const cleanup = () => { if (cleaned) return; cleaned = true; unsubscribe?.(); if (timer) clearInterval(timer); if (poll) clearInterval(poll); };
    const body = new ReadableStream<Uint8Array>({
      start: async (controller) => {
        let last = afterSeq;
        let ended = false;
        const send = (e: RunEvent) => {
          if (ended || e.seq <= last) return;
          last = e.seq;
          try { controller.enqueue(enc.encode(encodeRunEvent(e))); } catch { ended = true; return; }
          if (isTerminalRunEvent(e)) { ended = true; cleanup(); try { controller.close(); } catch { /* already closed */ } }
        };
        let replaying = true;
        const buffered: RunEvent[] = [];
        unsubscribe = log.subscribe?.(this.id, (e) => (replaying ? buffered.push(e) : send(e)));
        for (const e of await log.read(this.id, afterSeq)) send(e);
        replaying = false;
        for (const e of buffered) send(e);
        if (ended) return;
        const info = await log.info(this.id);
        if (info?.status === "closed") {
          for (const e of await log.read(this.id, last)) send(e);
          if (!ended) { ended = true; cleanup(); try { controller.close(); } catch { /* closed */ } }
          return;
        }
        if (ended || cleaned) return;
        if (!log.subscribe) poll = setInterval(() => { void (async () => { for (const e of await log.read(this.id, last)) send(e); })(); }, 250);
        if ((ro.keepAliveMs ?? 15_000) > 0) timer = setInterval(() => { if (!ended) try { controller.enqueue(enc.encode(encodeSseComment())); } catch { cleanup(); } }, ro.keepAliveMs ?? 15_000);
        // Timers never keep a Node process alive on their own.
        (timer as { unref?: () => void } | undefined)?.unref?.();
        (poll as { unref?: () => void } | undefined)?.unref?.();
      },
      cancel: () => {
        cleanup();
        if (options.origin && !(this.detached ?? ro.detached)) this.cancel("The client disconnected");
      },
    });
    return new Response(body, {
      status: 200,
      ...options.init,
      headers: { ...SSE_HEADERS, [RUN_PROTOCOL_HEADER]: "run", [RUN_ID_HEADER]: this.id, ...(options.init?.headers as Record<string, string> | undefined) },
    });
  }

  private finish(): void {
    this.closed = true;
    for (const id of [...this.approvals.keys()]) this.resolveApproval(id, "rejected", "run-ended");
    this.registry.release(this.id);
  }
}

/** Live runs in this process, plus the durable log they write to. */
export class RunRegistry {
  private readonly live = new Map<string, Run>();
  /** Who started each run (bounded). Replays and commands from anyone else are refused. */
  private readonly owners = new Map<string, string>();

  constructor(readonly options: RunRegistryOptions) {}

  get log(): EventLog { return this.options.log; }

  start(init: { runId?: string; owner?: string; signal?: AbortSignal; detached?: boolean } = {}): Run {
    const id = init.runId ?? newRunId();
    if (!/^[\w-]{8,64}$/.test(id)) throw new Error("Invalid run id");
    if (this.live.has(id)) throw new Error(`Run ${id} already exists`);
    const run = new Run(id, this, init.owner, init.signal, init.detached);
    this.live.set(id, run);
    if (init.owner !== undefined) {
      this.owners.set(id, init.owner);
      while (this.owners.size > 1000) { const k = this.owners.keys().next().value as string | undefined; if (!k) break; this.owners.delete(k); }
    }
    return run;
  }

  /** A running run in this process. */
  get(id: string): Run | undefined { return this.live.get(id); }

  release(id: string): void { this.live.delete(id); }

  /**
   * Resume or replay a run from the log. Works for finished runs too (the log keeps them for its TTL). Returns `undefined` when the run is
   * unknown, or when the run has an owner and `owner` does not match it (an unguessable id is not the only protection; an anonymous caller never reads an owned run).
   */
  async replay(id: string, afterSeq = 0, owner?: string): Promise<Response | undefined> {
    const known = this.owners.get(id);
    if (known !== undefined && known !== owner) return undefined;
    const live = this.live.get(id);
    if (live) return live.stream(afterSeq);
    if (!(await this.log.info(id))) return undefined;
    // A finished run has no live owner: a view of the log with the same wire format.
    return new Run(id, this, known).stream(afterSeq);
  }

  /** Apply a command from the UI. */
  command(id: string, command: RunCommand, owner?: string): { ok: boolean; error?: string } {
    const run = this.live.get(id);
    if (!run) return { ok: false, error: "That run is not active here" };
    const known = this.owners.get(id);
    if (known !== undefined && known !== owner) return { ok: false, error: "That run is not active here" };
    if (command.type === "cancel") { run.cancel(command.reason ?? "Cancelled by the user"); return { ok: true }; }
    const ok = run.resolveApproval(command.callId, command.type === "approve" ? "approved" : "rejected", "user");
    return ok ? { ok: true } : { ok: false, error: "Nothing is waiting for that approval" };
  }
}
