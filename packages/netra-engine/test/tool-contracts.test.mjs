import test from "node:test";
import assert from "node:assert/strict";
import { createArtifactStreamResponse, createModelAdapter, createSwarm, runPipeline, createResearchStage } from "netra-engine/server";
import { createModelPlanner, resolvePlan, planByRules, planToDirection } from "netra-engine";
import { readArtifactStream } from "netra-engine/stream";

const ctx = { query: "What is a florp?", turns: 1, visuals: "always", hasData: false, hasTemplates: false };
const stageCtx = { query: ctx.query, messages: [], plan: planByRules(ctx) };
async function collect(response) {
  const events = [];
  for await (const e of readArtifactStream(response)) events.push(e);
  return events;
}

test("a non-streaming chat adapter preserves message parts, roles and cancellation through the package entry", async () => {
  const messages = [{ role: "assistant", content: "Earlier." }, { role: "user", content: [{ type: "text", text: "Describe this" }, { type: "image", image: "fixture" }] }];
  const calls = [];
  const adapter = createModelAdapter(async (args) => { calls.push(args); return "One complete answer."; });
  const events = await collect(createArtifactStreamResponse({ ...adapter, messages, mode: "markdown" }));
  assert.deepEqual(calls[0].messages, messages);
  assert.ok(calls[0].abortSignal);
  assert.equal(events.find((e) => e.type === "message_done").content, "One complete answer.");
  assert.equal(await adapter.generateText({ prompt: "Classify this", system: "Director", temperature: 0 }), "One complete answer.");
  assert.deepEqual(calls[1].messages, [{ role: "user", content: "Classify this" }]);
  const stream = createModelAdapter(async function* () { yield "one "; yield "two"; });
  assert.equal(await stream.generateText({ prompt: "q" }), "one two");
});

test("cancelling the response body aborts the running model without waiting for another token", async () => {
  let started;
  const active = new Promise((resolve) => { started = resolve; });
  let signal;
  const response = createArtifactStreamResponse({ messages: [{ role: "user", content: "Hi" }], mode: "markdown",
    generateTextStream: async function* (args) {
      signal = args.abortSignal;
      const cancelled = new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
      started();
      await cancelled;
    },
  });
  await active;
  await response.body.cancel();
  assert.ok(signal.aborted);
});

test("vetoes survive model suggestions and reversals survive later neutral turns", async () => {
  // the planner read the earlier refusals ("no animations", "2d only") and reports them; host preferences hold on their own
  const plan = await resolvePlan({ ...ctx, history: ["no animations", "2d only"], preferences: { research: "off", followUps: "off" } },
    () => ({ features: { scene3d: true, motion: "step-through", visual: "animated", narrate: true, followUps: true, research: true }, declined: ["animation", "3d"] }));
  assert.equal(plan.medium, "ui");
  assert.equal(plan.motion, "none");
  assert.equal(plan.features.narrate || plan.features.research || plan.features.followUps, false);
  assert.doesNotMatch(planToDirection(plan), /must be animated|must animate/i);
  assert.notEqual(planByRules({ ...ctx, history: ["no animations", "animate it now"] }).motion, "none");
  let signal;
  const planner = createModelPlanner(({ abortSignal }) => { signal = abortSignal; return new Promise(() => {}); }, { timeoutMs: 10 });
  assert.equal((await resolvePlan(ctx, planner)).source, "rules");
  assert.ok(signal.aborted);
});

test("a text-only turn drops unsolicited model UI and research uses the host-supplied question", async () => {
  const events = await collect(createArtifactStreamResponse({ messages: [{ role: "user", content: "Just text please" }],
    generateTextStream: async function* () { yield 'Answer.<netra-ui title="Extra"><p>Extra</p></netra-ui>'; } }));
  assert.ok(!events.some((e) => e.type.startsWith("artifact_")));
  assert.equal(events.find((e) => e.type === "message_done").content, "Answer.");
  const queries = [];
  const research = createResearchStage({ search: (q) => { queries.push(q); return []; } });
  const response = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "Attachment marker: SAMPLE_DATA" }], query: "Explain how a propeller works",
    pipeline: [research], review: false, ensureVisual: false,
    generateTextStream: async function* () { yield "Answer."; },
  }));
  assert.ok(queries.length && queries.every((q) => !q.includes("SAMPLE_DATA")));
  assert.equal(response.find((e) => e.type === "plan").plan.medium, "ui", "3D requires a script-capable host");
});

test("the swarm completes deep dependencies, skips blocked agents, and honors an explicit empty selection", async () => {
  const ran = [];
  const mk = (id, dependsOn = []) => ({ id, label: id, description: id, dependsOn, run: () => { ran.push(id); return { context: id }; } });
  const agents = Array.from({ length: 9 }, (_, i) => mk(String(i), i ? [String(i - 1)] : []));
  agents.push(mk("cycleA", ["cycleB"]), mk("cycleB", ["cycleA"]), mk("missing", ["unknown"]), { ...mk("bad"), run() { throw Error("offline"); } }, mk("dependent", ["bad"]));
  const stage = createSwarm({ agents, when: () => true });
  const events = [];
  const result = await runPipeline([stage], stageCtx, (e) => events.push(e));
  assert.deepEqual(ran, Array.from({ length: 9 }, (_, i) => String(i)));
  assert.match(result.results.swarm.data.dependent.detail, /unavailable dependencies/);
  assert.ok(events.some((e) => e.id === "swarm.8" && e.status === "done"));
  assert.ok(events.some((e) => e.id === "swarm.cycleB" && e.status === "error"));
  ran.length = 0;
  await runPipeline([createSwarm({ agents, when: () => true, generateText: () => "[]" })], stageCtx, () => {});
  assert.deepEqual(ran, []);
});

test("tool deadlines cancel the provider and a slow summary preserves source evidence", async () => {
  let expired;
  const research = createResearchStage({ timeoutMs: 140, search: () => [{ title: "Gears", url: "https://example.org/gear", snippet: "Gears have teeth." }], generateText: () => new Promise(() => {}) });
  const stages = [
    { id: "slow", label: "Slow", timeoutMs: 10, run: ({ signal }) => { expired = signal; return new Promise(() => {}); } },
    { ...research, when: () => true },
  ];
  const out = await runPipeline(stages, stageCtx, () => {});
  assert.ok(expired.aborted);
  assert.match(out.evidence, /Gears have teeth/);
  assert.equal(out.sources.length, 1);
});
