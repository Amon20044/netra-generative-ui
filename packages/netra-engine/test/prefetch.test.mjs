// Research overlaps the intent engine: it starts on the instant rule plan while a host planner (a model call) decides, and its result is
// reused only when the final plan asks the same question of it; otherwise it runs again on the final plan.
import test from "node:test";
import assert from "node:assert/strict";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";

async function* chunks(t, n = 9) { for (let i = 0; i < t.length; i += n) yield t.slice(i, i + n); }
const collect = async (r) => { const o = []; for await (const e of readArtifactStream(r)) o.push(e); return o; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function stage(calls) {
  return {
    id: "research", label: "Researching", when: (ctx) => ctx.plan.features.research,
    prefetchKey: (ctx) => String(ctx.plan.features.scene3d),
    run: async (ctx) => { calls.push(ctx.plan.features.scene3d); await sleep(400); return { context: "FACT: propellers twist.", trust: "evidence", detail: "1 source" }; },
  };
}

test("the research stage runs once, alongside the intent engine, when the final plan matches the rule plan", async () => {
  const calls = [];
  const t0 = Date.now();
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "How does an aircraft propeller work? Show it in 3D" }], ensureVisual: false, allowScripts: true, search: async () => [],
    planner: async () => { await sleep(400); return {}; }, // decides nothing: the rule plan stands
    pipeline: [stage(calls)],
    generateTextStream: async () => chunks("Propellers twist.", 5),
  }));
  const ms = Date.now() - t0;
  assert.equal(calls.length, 1, "research ran once");
  assert.ok(ms < 750, `intent (400ms) and research (400ms) overlapped: ${ms}ms`);
  const done = events.find((e) => e.type === "stage" && e.id === "research" && e.status === "done");
  assert.equal(done?.detail, "1 source", "the trail still reports the research");
});

test("when the intent engine changes what research depends on, research runs again on the final plan", async () => {
  const calls = [];
  await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "How does an aircraft propeller work? Show it in 3D" }], ensureVisual: false, allowScripts: true, search: async () => [],
    planner: async () => { await sleep(100); return { features: { scene3d: false, research: true }, visual: "static", source: "model" }; },
    pipeline: [stage(calls)],
    generateTextStream: async () => chunks("ok", 5),
  }));
  assert.deepEqual(calls.slice(-1), [false], "the final run used the final plan");
  assert.equal(calls.length, 2, "the early result was not reused");
});

test("without a host planner nothing is started early", async () => {
  const calls = [];
  await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "How does an aircraft propeller work? Show it in 3D" }], ensureVisual: false, allowScripts: true, search: async () => [],
    pipeline: [stage(calls)],
    generateTextStream: async () => chunks("ok", 5),
  }));
  assert.equal(calls.length, 1);
});
