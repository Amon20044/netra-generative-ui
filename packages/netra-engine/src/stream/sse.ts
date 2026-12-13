import { SseDecoder } from "./decoder.js";
import { isTerminalRunEvent, RunSseDecoder, RUN_PROTOCOL_HEADER, type RunEvent } from "../agent/events.js";
import type { ArtifactStreamEvent } from "../types/stream.js";

export interface ReadStreamOptions {
  /** Every run event (run protocol only): narration, graph, tools, approvals, and the events that carry the answer. */
  onRunEvent?: (event: RunEvent) => void;
  /**
   * Reconnect after a dropped connection (run protocol only): called with the last `seq` seen, returns a Response that replays everything
   * after it. Return `undefined` to give up. Up to 3 attempts; events already seen are skipped by `seq`.
   */
  resume?: (afterSeq: number) => Promise<Response | undefined>;
  /**
   * Treat the connection as dead after this long without a single byte (keep-alive comments count). Run streams send a keep-alive
   * every 15 s, so the default 45 s only fires on a silently hung connection; the run then resumes from the last event. 0 disables.
   * Plain (non-run) streams use twice this value.
   */
  idleTimeoutMs?: number;
  /**
   * Give up when no real event arrives for this long, even though keep-alive comments still flow (the server is up but the answer is
   * stuck). Not resumable: resuming would only replay the same stuck run. Default 200000 (a little above the server's own 150 s
   * progress watchdog, so the server's clearer message normally arrives first). 0 disables.
   */
  stallTimeoutMs?: number;
}

/** Wait for the next chunk, but no longer than the byte-idle limit or the time left before the progress deadline. */
async function nextChunk(reader: ReadableStreamDefaultReader<Uint8Array>, idleMs: number, heardAt: number, stallMs: number): Promise<ReadableStreamReadResult<Uint8Array>> {
  const left = stallMs > 0 ? heardAt + stallMs - Date.now() : Infinity;
  if (left <= 0) {
    await reader.cancel().catch(() => undefined);
    throw new StreamInterruptedError("The answer stopped making progress.", false);
  }
  if (left < (idleMs > 0 ? idleMs : Infinity)) {
    try {
      return await readWithin(reader, left);
    } catch (error) {
      if (error instanceof StreamInterruptedError) throw new StreamInterruptedError("The answer stopped making progress.", false);
      throw error;
    }
  }
  return readWithin(reader, idleMs);
}

/** The connection went quiet or closed before the answer finished. `resumable` is false once reconnecting was tried and failed. */
export class StreamInterruptedError extends Error {
  readonly code = "stream_interrupted";
  constructor(message = "The connection dropped before the answer finished.", readonly resumable = false) {
    super(message);
    this.name = "StreamInterruptedError";
  }
}

const IDLE = Symbol("idle");
/** `reader.read()` that gives up after `ms` without data (cancelling the reader so the socket is released). */
async function readWithin(reader: ReadableStreamDefaultReader<Uint8Array>, ms: number): Promise<ReadableStreamReadResult<Uint8Array>> {
  if (!(ms > 0)) return reader.read();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const idle = new Promise<typeof IDLE>((resolve) => { timer = setTimeout(() => resolve(IDLE), ms); });
  try {
    const result = await Promise.race([reader.read(), idle]);
    if (result === IDLE) {
      await reader.cancel().catch(() => undefined);
      throw new StreamInterruptedError("No data arrived for a while; the connection seems to have stalled.", true);
    }
    return result;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Consume a `fetch` Response body as a stream of protocol events. Yields each
 * decoded {@link ArtifactStreamEvent} as it arrives.
 */
export async function* readArtifactStream(
  response: Response,
  signal?: AbortSignal,
  options: ReadStreamOptions = {},
): AsyncGenerator<ArtifactStreamEvent, void, unknown> {
  if (!response.body) {
    throw new Error("Response has no readable body");
  }
  if (response.headers.get(RUN_PROTOCOL_HEADER) === "run") {
    yield* readRunStream(response, signal, options);
    return;
  }

  const reader = response.body.getReader();
  const textDecoder = new TextDecoder();
  const sseDecoder = new SseDecoder();
  const idleMs = (options.idleTimeoutMs ?? 45_000) * 2;
  const stallMs = options.stallTimeoutMs ?? 200_000;
  let heardAt = Date.now();

  try {
    while (true) {
      if (signal?.aborted) break;
      const { done, value } = await nextChunk(reader, idleMs, heardAt, stallMs);
      if (done) break;
      const text = textDecoder.decode(value, { stream: true });
      for (const event of sseDecoder.push(text)) {
        heardAt = Date.now();
        yield event;
      }
    }
    for (const event of sseDecoder.flush()) {
      yield event;
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * The run protocol: frames are run events (`id:` = seq). Yields the answer's own events (carried in `payload.legacy`) in order, hands every
 * run event to `onRunEvent`, de-duplicates by `seq`, and reconnects with the last seq when the connection drops before the run ended.
 */
async function* readRunStream(response: Response, signal: AbortSignal | undefined, options: ReadStreamOptions): AsyncGenerator<ArtifactStreamEvent, void, unknown> {
  let current: Response | undefined = response;
  let last = 0;
  let terminal = false;
  let heardAt = Date.now();
  const stallMs = options.stallTimeoutMs ?? 200_000;
  for (let attempt = 0; current?.body; attempt++) {
    const reader = current.body.getReader();
    const text = new TextDecoder();
    const decoder = new RunSseDecoder();
    const handle = function* (events: RunEvent[]): Generator<ArtifactStreamEvent> {
      for (const e of events) {
        if (e.seq <= last) continue;
        last = e.seq;
        heardAt = Date.now();
        options.onRunEvent?.(e);
        if (e.payload.legacy) yield e.payload.legacy;
        if (isTerminalRunEvent(e)) terminal = true;
      }
    };
    const idleMs = options.idleTimeoutMs ?? 45_000;
    let dropped: unknown;
    try {
      for (;;) {
        if (signal?.aborted) return;
        const { done, value } = await nextChunk(reader, idleMs, heardAt, stallMs);
        if (done) break;
        yield* handle(decoder.push(text.decode(value, { stream: true })));
      }
      yield* handle(decoder.flush());
    } catch (error) {
      if (signal?.aborted) return;
      // A stalled answer is not a dropped connection: resuming would replay the same stuck run.
      if (!options.resume || terminal || (error instanceof StreamInterruptedError && !error.resumable)) throw error;
      dropped = error;
    } finally {
      try { reader.releaseLock(); } catch { /* a cancelled read may still hold the lock */ }
    }
    if (terminal || signal?.aborted) return;
    // Closed or stalled before the run finished: reconnect from the last event, then report it honestly instead of ending quietly.
    if (!options.resume || attempt >= 3) {
      throw dropped instanceof StreamInterruptedError ? new StreamInterruptedError(dropped.message, false) : new StreamInterruptedError();
    }
    await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    current = await options.resume(last).catch(() => undefined);
    if (current && !current.ok) current = undefined;
    if (!current?.body) throw new StreamInterruptedError("The connection dropped and the answer could not be resumed.", false);
  }
}
