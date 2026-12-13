import type { RunEvent, RunEventDraft } from "./events.js";
import { isTerminalRunEvent } from "./events.js";

type MaybePromise<T> = T | Promise<T>;

/**
 * The durable event log: events are persisted BEFORE they are broadcast, and `seq` is assigned here, so a client that reconnects with the last
 * `seq` it saw gets exactly what it missed, in order, with no duplicates. Implement this over KV, D1, a Durable Object or Postgres
 * (an outbox table) for multi-instance deployments; `MemoryEventLog` is the in-process default.
 */
export interface EventLog {
  /** Persist an event and assign `event_id`, `seq` (monotonic per run, starting at 1) and `timestamp`. */
  append(runId: string, draft: RunEventDraft): MaybePromise<RunEvent>;
  /** Events with `seq > afterSeq`, in order. */
  read(runId: string, afterSeq?: number, limit?: number): MaybePromise<RunEvent[]>;
  /**
   * Receive events appended after this call, synchronously after they are persisted. Returns an unsubscribe function.
   * Optional: a log without it only supports polling replay.
   */
  subscribe?(runId: string, listener: (event: RunEvent) => void): () => void;
  /** What the log knows about a run. `closed` means a terminal event was persisted. */
  info(runId: string): MaybePromise<RunLogInfo | undefined>;
}

export interface RunLogInfo {
  runId: string;
  status: "running" | "closed";
  /** First seq still held (greater than 1 when the log dropped old events). */
  firstSeq: number;
  lastSeq: number;
  /** True when old events were dropped, so a replay from seq 0 is incomplete. */
  truncated: boolean;
  createdAt: number;
}

export interface MemoryEventLogOptions {
  /** Runs kept in memory (oldest evicted first). Default 200. */
  maxRuns?: number;
  /** Events kept per run. Default 6000. When exceeded the oldest are dropped and `truncated` is set. */
  maxEventsPerRun?: number;
  /** How long a closed run stays replayable (ms). Default 30 minutes. */
  ttlMs?: number;
  now?: () => number;
}

interface Slot {
  events: RunEvent[];
  seq: number;
  closed: boolean;
  truncated: boolean;
  createdAt: number;
  touched: number;
  listeners: Set<(event: RunEvent) => void>;
}

export class MemoryEventLog implements EventLog {
  private readonly runs = new Map<string, Slot>();
  private readonly maxRuns: number;
  private readonly maxEvents: number;
  private readonly ttl: number;
  private readonly now: () => number;

  constructor(options: MemoryEventLogOptions = {}) {
    this.maxRuns = options.maxRuns ?? 200;
    this.maxEvents = options.maxEventsPerRun ?? 6000;
    this.ttl = options.ttlMs ?? 30 * 60_000;
    this.now = options.now ?? Date.now;
  }

  private slot(runId: string, create: boolean): Slot | undefined {
    this.sweep();
    let s = this.runs.get(runId);
    if (!s && create) {
      s = { events: [], seq: 0, closed: false, truncated: false, createdAt: this.now(), touched: this.now(), listeners: new Set() };
      this.runs.set(runId, s);
      while (this.runs.size > this.maxRuns) {
        const oldest = [...this.runs.entries()].find(([, v]) => v.closed) ?? [...this.runs.entries()][0];
        if (!oldest) break;
        this.runs.delete(oldest[0]);
      }
    }
    return s;
  }

  private sweep(): void {
    const t = this.now();
    for (const [id, s] of this.runs) if (s.closed && t - s.touched > this.ttl) this.runs.delete(id);
  }

  append(runId: string, draft: RunEventDraft): RunEvent {
    const s = this.slot(runId, true)!;
    if (s.closed) throw new Error(`run ${runId} is closed`);
    s.seq += 1;
    const e: RunEvent = {
      event_id: `evt_${s.seq}`,
      run_id: runId,
      seq: s.seq,
      timestamp: new Date(this.now()).toISOString(),
      type: draft.type,
      channel: draft.channel,
      source: draft.source,
      payload: draft.payload,
    };
    s.events.push(e);
    if (s.events.length > this.maxEvents) {
      s.events.splice(0, s.events.length - this.maxEvents);
      s.truncated = true;
    }
    s.touched = this.now();
    if (isTerminalRunEvent(e)) s.closed = true;
    // Persisted first, then broadcast. A listener that throws never loses the event.
    for (const fn of [...s.listeners]) {
      try { fn(e); } catch { /* a bad subscriber must not break the run */ }
    }
    return e;
  }

  read(runId: string, afterSeq = 0, limit = Number.POSITIVE_INFINITY): RunEvent[] {
    const s = this.slot(runId, false);
    if (!s) return [];
    s.touched = this.now();
    const out: RunEvent[] = [];
    for (const e of s.events) {
      if (e.seq <= afterSeq) continue;
      out.push(e);
      if (out.length >= limit) break;
    }
    return out;
  }

  subscribe(runId: string, listener: (event: RunEvent) => void): () => void {
    const s = this.slot(runId, true)!;
    s.listeners.add(listener);
    return () => { s.listeners.delete(listener); };
  }

  info(runId: string): RunLogInfo | undefined {
    const s = this.slot(runId, false);
    if (!s) return undefined;
    return { runId, status: s.closed ? "closed" : "running", firstSeq: s.events[0]?.seq ?? s.seq + 1, lastSeq: s.seq, truncated: s.truncated, createdAt: s.createdAt };
  }
}
