import test from "node:test";
import assert from "node:assert/strict";
import { readArtifactStream, StreamInterruptedError, encodeRunEvent, RUN_PROTOCOL_HEADER } from "../dist/stream/index.js";
import { ModelStalledError } from "../dist/server/index.js";
import { modelTextChunks } from "../dist/server/modelAdapter.js";

const enc = new TextEncoder();
const runEvent = (seq, type, payload = {}) => ({ event_id: `e${seq}`, run_id: "r1", seq, timestamp: new Date(seq).toISOString(), type, channel: "control", source: { manager_id: "manager_root" }, payload });

function runResponse(frames, { hang = false } = {}) {
  const body = new ReadableStream({
    start(controller) {
      for (const f of frames) controller.enqueue(enc.encode(f));
      if (!hang) controller.close();
    },
  });
  return new Response(body, { headers: { [RUN_PROTOCOL_HEADER]: "run", "Content-Type": "text/event-stream" } });
}

test("a run stream that closes before it finishes is reported, not ended quietly", async () => {
  const frames = [encodeRunEvent(runEvent(1, "run.started"))];
  const events = [];
  await assert.rejects(async () => { for await (const e of readArtifactStream(runResponse(frames))) events.push(e); }, (e) => e instanceof StreamInterruptedError && e.resumable === false);
});

test("a hung connection is detected and resumed from the last event", async () => {
  const frames = [encodeRunEvent(runEvent(1, "run.started"))];
  const resumed = [];
  const resume = async (after) => { resumed.push(after); return runResponse([encodeRunEvent(runEvent(2, "run.completed"))]); };
  const t = Date.now();
  for await (const _ of readArtifactStream(runResponse(frames, { hang: true }), undefined, { resume, idleTimeoutMs: 80 })) { /* drain */ }
  assert.deepEqual(resumed, [1]);
  assert.ok(Date.now() - t < 2000);
});

test("model stall timeouts end a silent model with a clear error", async () => {
  async function* silent() { await new Promise((r) => setTimeout(r, 400)); yield "late"; }
  await assert.rejects(async () => { for await (const _ of modelTextChunks(silent(), undefined, { firstChunkMs: 50 })) { /* */ } }, (e) => e instanceof ModelStalledError && !e.started && /did not start/.test(e.message));
  async function* stops() { yield "Hello"; await new Promise((r) => setTimeout(r, 400)); yield " world"; }
  await assert.rejects(async () => { for await (const _ of modelTextChunks(stops(), undefined, { idleMs: 50 })) { /* */ } }, (e) => e instanceof ModelStalledError && e.started && /stopped writing/.test(e.message));
  async function* fine() { yield "a"; yield "b"; }
  const out = [];
  for await (const c of modelTextChunks(fine(), undefined, { firstChunkMs: 1000, idleMs: 1000 })) out.push(c);
  assert.deepEqual(out, ["a", "b"]);
});

test("keep-alives alone do not keep a stuck answer alive: the client stops waiting and does not resume", async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(enc.encode(encodeRunEvent(runEvent(1, "run.started"))));
      const t = setInterval(() => { try { controller.enqueue(enc.encode(": keep-alive\n\n")); } catch { clearInterval(t); } }, 20);
      setTimeout(() => clearInterval(t), 3000);
    },
  });
  const response = new Response(body, { headers: { [RUN_PROTOCOL_HEADER]: "run", "Content-Type": "text/event-stream" } });
  const resumed = [];
  const t = Date.now();
  await assert.rejects(async () => {
    for await (const _ of readArtifactStream(response, undefined, { resume: async (a) => { resumed.push(a); return undefined; }, idleTimeoutMs: 1000, stallTimeoutMs: 150 })) { /* drain */ }
  }, (e) => e instanceof StreamInterruptedError && e.resumable === false && /stopped making progress/.test(e.message));
  assert.deepEqual(resumed, []);
  assert.ok(Date.now() - t < 1500);
});

test("the server ends a run whose answer goes silent, so every run reaches an end state", async () => {
  const { RunRegistry, MemoryEventLog } = await import("../dist/agent/index.js");
  const registry = new RunRegistry({ log: new MemoryEventLog(), progressTimeoutMs: 120, keepAliveMs: 0 });
  const run = registry.start();
  let cancelled = false;
  const silent = new ReadableStream({
    start(c) { c.enqueue(enc.encode('event: mode\ndata: {"type":"mode","mode":"flow"}\n\n')); },
    cancel() { cancelled = true; },
  });
  run.attach(new Response(silent, { headers: { "Content-Type": "text/event-stream" } }));
  const text = await run.stream().text();
  assert.match(text, /run\.failed/);
  assert.match(text, /stopped making progress/);
  assert.ok(cancelled, "the silent answer stream is cancelled");
  assert.ok(run.signal.aborted, "the models and tools behind it are aborted");
});
