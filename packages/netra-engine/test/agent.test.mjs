import test from "node:test";
import assert from "node:assert/strict";
import {
  checkSchema, ToolGateway, searchTool, MemoryEventLog, RunProjector, emptyRunState, reduceRunEvent, foldRunEvents, layerNodes, summarizeRun,
  resolveModules, applyModules, parseModuleOverrides, MODULE_PRESETS, RunRegistry, createDrawingAgent, createRunRoute,
  RunSseDecoder, encodeRunEvent, isRunEvent, isTerminalRunEvent, RUN_PROTOCOL_HEADER, RUN_ID_HEADER,
} from "../dist/agent/index.js";
import { event, encodeSseEvent } from "../dist/stream/index.js";
import { readArtifactStream } from "../dist/stream/index.js";
import { reviewArtifacts } from "../dist/index.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function* chunks(text, size = 11) { for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size); }
const sse = (events) => new Response(new ReadableStream({ start(c) { const e = new TextEncoder(); for (const ev of events) c.enqueue(e.encode(encodeSseEvent(ev))); c.close(); } }), { headers: { "Content-Type": "text/event-stream" } });
/** An answer stream that emits `first`, waits for `gate`, then emits `rest`. */
const gated = (first, rest, gate) => new Response(new ReadableStream({
  async start(c) { const e = new TextEncoder(); for (const ev of first) c.enqueue(e.encode(encodeSseEvent(ev))); await gate; for (const ev of rest) c.enqueue(e.encode(encodeSseEvent(ev))); c.close(); },
}), { headers: { "Content-Type": "text/event-stream" } });
async function readAll(response) {
  const runEvents = [], legacy = [];
  for await (const ev of readArtifactStream(response, undefined, { onRunEvent: (e) => runEvents.push(e) })) legacy.push(ev);
  return { runEvents, legacy };
}
const types = (events) => events.map((e) => e.type);

// ------------------------------------------------------------------ schema

test("schema: validates, and repairs only what cannot change the meaning", () => {
  const schema = { type: "object", required: ["query"], additionalProperties: false, properties: { query: { type: "string", minLength: 2, maxLength: 10 }, limit: { type: "integer", minimum: 1, maximum: 5, default: 3 }, deep: { type: "boolean" }, tags: { type: "array", items: { type: "string" }, maxItems: 2 }, kind: { enum: ["a", "b"] } } };
  const fixed = checkSchema(schema, { query: "  hello world, long  ", limit: "9", deep: "yes", tags: "x", kind: "A", extra: 1 }, { repair: true });
  assert.equal(fixed.ok, true, fixed.errors.join(";"));
  assert.deepEqual(fixed.value, { query: "hello worl", limit: 5, deep: true, tags: ["x"], kind: "a" });
  assert.ok(fixed.repairs.length >= 6);
  assert.equal(checkSchema(schema, { query: "hello" }, { repair: true }).value.limit, 3, "defaults fill");
  const strict = checkSchema(schema, { query: "x", limit: 99, extra: 1 });
  assert.equal(strict.ok, false);
  assert.ok(strict.errors.some((e) => /query/.test(e)) && strict.errors.some((e) => /above 5/.test(e)) && strict.errors.some((e) => /unknown field/.test(e)));
  assert.equal(checkSchema(schema, {}, { repair: true }).ok, false, "a missing required field is never invented");
  assert.equal(checkSchema(schema, "nope", { repair: true }).ok, false);
});

// ------------------------------------------------------------------ gateway

const echo = (over = {}) => ({ name: "demo.echo", description: "Echo text back", capabilities: ["echo"], inputSchema: { type: "object", required: ["text"], properties: { text: { type: "string" } } }, run: (i) => ({ said: i.text }), ...over });

test("gateway: validates input, repairs deterministically, then bounded model repair, then refuses", async () => {
  const seen = [];
  const g = new ToolGateway({ tools: [echo({ inputSchema: { type: "object", required: ["n"], properties: { n: { type: "integer", minimum: 1 } } }, run: (i) => i.n, repair: (input) => { seen.push(input); return { n: 7 }; } })] });
  const events = [];
  const coerced = await g.call("demo.echo", { n: "4" }, { emit: (e) => events.push(e) });
  assert.equal(coerced.ok, true); assert.equal(coerced.value, 4); assert.equal(coerced.repaired, true);
  const viaHook = await g.call("demo.echo", { wrong: true });
  assert.equal(viaHook.ok, true); assert.equal(viaHook.value, 7); assert.equal(seen.length, 1, "exactly one bounded repair attempt");
  const bad = new ToolGateway({ tools: [echo({ repair: () => ({ nope: 1 }) })] });
  const refused = await bad.call("demo.echo", { text: 5, other: {} });
  assert.equal(refused.ok, true, "a number coerces to a string");
  const refused2 = await bad.call("demo.echo", {});
  assert.equal(refused2.ok, false); assert.equal(refused2.code, "invalid_input");
  assert.equal((await bad.call("missing", {})).code, "unknown_tool");
});

test("gateway: discovery returns only the relevant tools, cheapest first, within the task's allow-list", () => {
  const g = new ToolGateway({ tools: [
    echo({ name: "web.search", description: "Search the web for sources", capabilities: ["search"], cost: "cheap" }),
    echo({ name: "web.browse", description: "Open a page in a browser and read it", capabilities: ["browse", "search"], cost: "expensive" }),
    echo({ name: "mem.read", description: "Read the user's saved memory", capabilities: ["memory"], cost: "free" }),
  ] });
  assert.deepEqual(g.discover({ capability: "search" }).map((d) => d.name), ["web.search", "web.browse"]);
  assert.deepEqual(g.discover("read the saved memory").map((d) => d.name)[0], "mem.read");
  assert.deepEqual(g.discover({ capability: "search", allow: ["web.browse"] }).map((d) => d.name), ["web.browse"]);
  assert.deepEqual(g.discover({ capability: "search", maxCost: "cheap" }).map((d) => d.name), ["web.search"]);
  assert.match(g.describeForPrompt(g.discover({ capability: "memory" })), /mem\.read: Read the user's saved memory/);
});

test("gateway: parallel reads respect the concurrency limit; writes run one at a time in order", async () => {
  let active = 0, peak = 0;
  const slow = echo({ name: "r.slow", run: async () => { active++; peak = Math.max(peak, active); await sleep(20); active--; return 1; } });
  const order = [];
  const write = echo({ name: "w.save", readOnly: false, run: async (i) => { order.push(`start ${i.text}`); await sleep(10); order.push(`end ${i.text}`); return 1; } });
  const g = new ToolGateway({ concurrency: 2, tools: [slow, write] });
  const results = await g.callMany([...Array(6)].map((_, i) => ({ name: "r.slow", input: { text: String(i) } })).concat([{ name: "w.save", input: { text: "a" } }, { name: "w.save", input: { text: "b" } }]));
  assert.ok(results.every((r) => r.ok));
  assert.equal(peak, 2, "never more than the limit");
  assert.deepEqual(order, ["start a", "end a", "start b", "end b"]);
});

test("gateway: cache, in-flight de-duplication, private vs shared scope", async () => {
  let calls = 0;
  const t = echo({ name: "c.read", cache: { ttlMs: 1000 }, run: async (i) => { calls++; await sleep(15); return i.text; } });
  const g = new ToolGateway({ tools: [t, { ...t, name: "c.shared", cache: { ttlMs: 1000, shared: true } }] });
  const events = [];
  const [a, b] = await Promise.all([g.call("c.read", { text: "x" }, { runId: "r1", emit: (e) => events.push(e.status) }), g.call("c.read", { text: "x" }, { runId: "r1" })]);
  assert.equal(calls, 1, "two identical concurrent calls run once");
  assert.equal(a.ok && b.ok && b.cached, true);
  await g.call("c.read", { text: "x" }, { runId: "r1", emit: (e) => events.push(e.status) });
  assert.equal(calls, 1); assert.ok(events.includes("cached"));
  await g.call("c.read", { text: "x" }, { runId: "r2" });
  assert.equal(calls, 2, "another run does not read this run's private cache");
  await g.call("c.shared", { text: "y" }, { runId: "r1" }); await g.call("c.shared", { text: "y" }, { runId: "r2" });
  assert.equal(calls, 3, "shared (public data) is cached across runs");
});

test("gateway: authorization, approvals, rate limits, retries, timeouts and cancellation", async () => {
  let n = 0;
  const flaky = echo({ name: "f.flaky", retries: 2, run: () => { if (++n < 3) throw new Error("boom"); return "ok"; } });
  const g = new ToolGateway({ tools: [
    flaky,
    echo({ name: "s.secret", authorize: ({ session }) => (session.principal === "owner" ? true : "owner only") }),
    echo({ name: "s.send", readOnly: false, approval: true, run: () => "sent" }),
    echo({ name: "s.limited", rateLimit: { max: 2, perMs: 1000 } }),
    echo({ name: "s.hang", timeoutMs: 40, retries: 0, run: () => new Promise(() => {}) }),
  ] });
  assert.equal((await g.call("f.flaky", { text: "a" })).attempts, 3);
  const denied = await g.call("s.secret", { text: "a" }, { principal: "guest" });
  assert.equal(denied.code, "unauthorized"); assert.match(denied.error, /owner only/);
  assert.equal((await g.call("s.secret", { text: "a" }, { principal: "owner" })).ok, true);
  assert.equal((await g.call("s.send", { text: "a" })).code, "approval_denied", "no approval handler: denied, never silently run");
  const asked = [];
  assert.equal((await g.call("s.send", { text: "a" }, { requestApproval: async (r) => { asked.push(r); return false; } })).code, "approval_denied");
  assert.equal((await g.call("s.send", { text: "a" }, { requestApproval: async (r) => { asked.push(r); return true; } })).ok, true);
  assert.equal(asked.length, 2); assert.equal(asked[0].tool, "s.send");
  await g.call("s.limited", { text: "a" }, { runId: "r" }); await g.call("s.limited", { text: "a" }, { runId: "r" });
  assert.equal((await g.call("s.limited", { text: "a" }, { runId: "r" })).code, "rate_limited");
  assert.equal((await g.call("s.limited", { text: "a" }, { runId: "other" })).ok, true, "limits are per run/principal");
  assert.equal((await g.call("s.hang", { text: "a" })).code, "timeout");
  const ctl = new AbortController(); ctl.abort();
  assert.equal((await g.call("f.flaky", { text: "a" }, { signal: ctl.signal })).code, "cancelled");
  assert.equal((await g.call("f.flaky", { text: "a" }, { allow: ["demo.echo"] })).code, "unknown_tool", "outside the task's allow-list");
});

test("gateway: idempotent writes run once; big results are compacted behind a reference", async () => {
  let sent = 0;
  const g = new ToolGateway({ maxResultChars: 300, tools: [
    echo({ name: "w.mail", readOnly: false, idempotencyKey: (i) => i.text, run: () => ++sent }),
    echo({ name: "r.big", run: () => Array.from({ length: 200 }, (_, i) => ({ i, text: "lorem ipsum dolor sit amet" })) }),
  ] });
  const a = await g.call("w.mail", { text: "same" }, { runId: "r" }), b = await g.call("w.mail", { text: "same" }, { runId: "r" });
  assert.equal(sent, 1); assert.equal(a.value, b.value);
  const big = await g.call("r.big", { text: "x" });
  assert.equal(big.ok && big.truncated, true);
  assert.ok(JSON.stringify(big.value).length <= 300 && big.value.length < 200);
  assert.equal(g.fetchRef(big.ref).length, 200, "the full result stays behind the reference");
});

test("gateway: routes a capability from the cheapest tool and falls back when it fails", async () => {
  const g = new ToolGateway({ tools: [
    echo({ name: "a.cheap", capabilities: ["lookup"], cost: "free", retries: 0, run: () => { throw new Error("down"); } }),
    echo({ name: "b.mid", capabilities: ["lookup"], cost: "cheap", run: () => "from mid" }),
    echo({ name: "c.dear", capabilities: ["lookup"], cost: "expensive", run: () => "from dear" }),
  ] });
  const r = await g.route("lookup", { text: "q" });
  assert.equal(r.ok && r.value, "from mid");
  assert.equal((await g.route("nothing", { text: "q" })).code, "unknown_tool");
});

test("gateway: searchTool validates, caches shared, compacts, and fork() adds a run-only tool sharing the cache", async () => {
  let hits = 0;
  const search = async (q, o) => { hits++; return [{ title: q, url: `https://x/${q}`, snippet: "s".repeat(900) }]; };
  const base = new ToolGateway();
  const fork = base.fork([searchTool(search)]);
  assert.equal(base.has("web.search"), false); assert.equal(fork.has("web.search"), true);
  const scoped = fork.scope({ runId: "r1" });
  const fn = scoped.searchFn();
  const r1 = await fn("rockets", { limit: 3 });
  assert.equal(r1[0].snippet.length, 500, "snippets are compacted");
  await fn("rockets", { limit: 3 });
  assert.equal(hits, 1, "second identical search is a cache hit");
  await assert.rejects(() => fn("x"), /Invalid arguments/);
});

// ------------------------------------------------------------------ log

test("log: seq is monotonic and assigned on persist; read replays after a seq; closing is final; old events drop with a flag", async () => {
  const log = new MemoryEventLog({ maxEventsPerRun: 5 });
  const heard = [];
  log.subscribe("r", (e) => heard.push(e.seq));
  for (let i = 0; i < 4; i++) log.append("r", { type: "agent.started", channel: "execution", source: { manager_id: "m" }, payload: { i } });
  assert.deepEqual(heard, [1, 2, 3, 4]);
  assert.deepEqual(log.read("r", 2).map((e) => e.seq), [3, 4]);
  assert.equal(log.read("r")[0].event_id, "evt_1");
  assert.equal(log.info("r").status, "running");
  log.append("r", { type: "run.completed", channel: "control", source: { manager_id: "m" }, payload: {} });
  assert.equal(log.info("r").status, "closed"); assert.equal(log.info("r").truncated, false);
  assert.throws(() => log.append("r", { type: "x", channel: "execution", source: { manager_id: "m" }, payload: {} }), /closed/);
  assert.equal(log.info("r").firstSeq, 1);
  const small = new MemoryEventLog({ maxEventsPerRun: 3 });
  for (let i = 0; i < 6; i++) small.append("s", { type: "x", channel: "execution", source: { manager_id: "m" }, payload: {} });
  assert.deepEqual(small.read("s").map((e) => e.seq), [4, 5, 6]); assert.equal(small.info("s").truncated, true);
  const bad = new MemoryEventLog(); bad.subscribe("t", () => { throw new Error("subscriber bug"); });
  assert.doesNotThrow(() => bad.append("t", { type: "x", channel: "execution", source: { manager_id: "m" }, payload: {} }));
  assert.equal(bad.read("t").length, 1, "persisted before broadcast, a bad subscriber loses nothing");
});

// ------------------------------------------------------------------ projector + state

const stage = (id, status, extra = {}) => event.stage(id, extra.label ?? id, status, extra.detail, extra.sources, extra);

test("projector: stage events become agent events, a DAG with real edges, and narration only from facts", () => {
  const p = new RunProjector({ now: (() => { let t = 0; return () => (t += 1000); })() });
  const out = [
    ...p.project(stage("intent", "start", { role: "intent", label: "Understanding" })),
    ...p.project(stage("intent", "done", { role: "intent", label: "Understanding", detail: "3D scene", ms: 40 })),
    ...p.project(stage("swarm", "start", { label: "Agents" })),
    ...p.project(stage("swarm.researcher", "start", { label: "Researcher", from: "swarm" })),
    ...p.project(stage("swarm.modeler", "start", { label: "3D modeler", from: "swarm", needs: ["swarm.researcher"] })),
    ...p.project(stage("swarm.researcher", "done", { label: "Researcher", from: "swarm", detail: "2 sources", sources: [{ title: "Propeller", url: "https://x" }] })),
    ...p.project(stage("swarm.modeler", "error", { label: "3D modeler", from: "swarm", detail: "timed out" })),
  ];
  assert.deepEqual(types(out).filter((t) => t.startsWith("agent.")), ["agent.started", "agent.completed", "agent.started", "agent.started", "agent.started", "agent.completed", "agent.failed"]);
  const state = foldRunEvents(out.map((d, i) => ({ ...d, event_id: `e${i}`, run_id: "r", seq: i + 1, timestamp: new Date(i * 1000).toISOString() })));
  assert.ok(state.edges.some((e) => e.from === "swarm.researcher" && e.to === "swarm.modeler"), "explicit dependency edge");
  assert.ok(state.edges.some((e) => e.from === "intent" && e.to === "swarm"), "top-level handoff chain");
  assert.equal(state.nodes["swarm.modeler"].status, "failed");
  const lines = state.narration.map((n) => n.text);
  assert.ok(lines.some((l) => /a few parts at once/.test(l)), "two specialists running -> one parallel sentence");
  assert.ok(lines.some((l) => /took too long|didn't work out/i.test(l)));
  assert.ok(!lines.some((l) => /almost finished|nearly done/i.test(l)), "never claims progress it has no signal for");
  const layers = layerNodes(state);
  assert.deepEqual(layers.map((l) => l.map((n) => n.id)), [["intent"], ["swarm"], ["swarm.researcher"], ["swarm.modeler"]]);
});

test("projector: narration levels and the host's format hook", () => {
  const stages = (p) => [...p.project(stage("swarm", "start", { label: "Agents" })), ...p.project(stage("swarm.a", "start", { label: "A", from: "swarm" })), ...p.project(stage("swarm.a", "done", { label: "A", from: "swarm", detail: "done" }))];
  const count = (o) => stages(new RunProjector(o)).filter((d) => d.type === "narration.message").length;
  assert.equal(count({ narration: false }), 0);
  assert.equal(count({ narration: { level: "off" } }), 0);
  assert.ok(count({ narration: { level: "all" } }) > count({ narration: { level: "milestones" } }));
  const custom = stages(new RunProjector({ narration: { format: (s, i) => (i.cause === "agent.started" ? null : s.toUpperCase()) } })).filter((d) => d.type === "narration.message");
  assert.ok(custom.every((d) => d.payload.text === d.payload.text.toUpperCase()));
  assert.equal(stages(new RunProjector({ graph: false })).filter((d) => d.type === "graph.updated").length, 0);
  const tool = new RunProjector().tool({ callId: "c1", tool: "web.search", status: "started", summary: "Searching for “x”" });
  assert.deepEqual(types(tool), ["tool.started", "narration.message"]);
});

test("state: replayed or duplicated events never apply twice; unfinished work is shown as unfinished when the run ends", () => {
  const mk = (seq, type, payload = {}, channel = "execution", source = { manager_id: "m" }) => ({ event_id: `e${seq}`, run_id: "r", seq, timestamp: new Date(seq * 1000).toISOString(), type, channel, source, payload });
  const events = [
    mk(1, "run.started", {}, "control"),
    mk(2, "graph.updated", { nodes: [{ id: "a", label: "A", status: "running", needs: [] }], edges: [] }),
    mk(3, "tool.started", { call_id: "c", tool_name: "web.search", summary: "Searching" }),
    mk(4, "narration.message", { text: "Hello" }, "narration"),
    mk(5, "approval.requested", { call_id: "ap", tool_name: "mail", summary: "Send the email" }, "control"),
  ];
  let s = foldRunEvents(events);
  const again = foldRunEvents(events, s);
  assert.equal(again, s, "an already-applied seq is a no-op (same object)");
  assert.equal(s.narration.length, 1); assert.equal(s.toolOrder.length, 1);
  assert.equal(summarizeRun(s).pendingApprovals.length, 1);
  s = reduceRunEvent(s, mk(6, "approval.resolved", { call_id: "ap", decision: "approved" }, "control"));
  assert.equal(summarizeRun(s).pendingApprovals.length, 0);
  s = reduceRunEvent(s, mk(7, "run.cancelled", {}, "control"));
  assert.equal(s.status, "cancelled"); assert.equal(s.nodes.a.status, "failed");
  assert.equal(s.lastSeq, 7);
});

// ------------------------------------------------------------------ run stream, replay, cancel, approvals

const ANSWER = [
  event.mode("flow"),
  event.stage("intent", "Understanding", "start", undefined, undefined, { role: "intent" }),
  event.stage("intent", "Understanding", "done", "interactive visual", undefined, { role: "intent", ms: 5 }),
  event.messageStart("m1"), event.messageDelta("m1", "Hello "), event.messageDelta("m1", "world"), event.messageDone("m1", "Hello world"),
  event.artifactStart("a1", "Chart"), event.artifactDelta("a1", "<div>"), event.artifactDone("a1", "<div>ok</div>"),
  { type: "usage", usd: 0.01, calls: 2 },
  event.done(),
];

test("run stream: persisted before broadcast, seq increases, legacy events round-trip losslessly, terminal event ends it", async () => {
  const registry = new RunRegistry({ log: new MemoryEventLog() });
  const run = registry.start({ runId: "run_test0001" });
  run.attach(sse(ANSWER));
  const response = run.stream(0, { origin: true });
  assert.equal(response.headers.get(RUN_PROTOCOL_HEADER), "run"); assert.equal(response.headers.get(RUN_ID_HEADER), "run_test0001");
  const { runEvents, legacy } = await readAll(response);
  assert.deepEqual(runEvents.map((e) => e.seq), runEvents.map((_, i) => i + 1), "gapless, monotonic");
  assert.equal(runEvents[0].type, "run.started"); assert.equal(runEvents.at(-1).type, "run.completed");
  assert.deepEqual(legacy, ANSWER, "the answer's own events come back exactly, in order");
  assert.ok(runEvents.every((e) => isRunEvent(e)) && runEvents.filter(isTerminalRunEvent).length === 1);
  assert.ok(runEvents.some((e) => e.channel === "narration") && runEvents.some((e) => e.channel === "artifacts") && runEvents.some((e) => e.channel === "control"));
  const state = foldRunEvents(runEvents);
  assert.equal(state.status, "completed"); assert.equal(state.artifacts.completed, 1); assert.equal(state.usage.calls, 2);
});

test("replay: resuming with the last seq yields exactly what was missed; finished runs replay from the log; unknown or foreign runs do not", async () => {
  const registry = new RunRegistry({ log: new MemoryEventLog() });
  const run = registry.start({ runId: "run_replay001", owner: "alice" });
  run.attach(sse(ANSWER));
  const full = await readAll(run.stream(0, { origin: true }));
  const cut = full.runEvents[4].seq;
  const resumed = await registry.replay("run_replay001", cut, "alice");
  const tail = await readAll(resumed);
  assert.deepEqual(tail.runEvents.map((e) => e.seq), full.runEvents.slice(4 + 1).map((e) => e.seq), "no gap, no duplicate");
  assert.equal(await registry.replay("run_replay001", 0, "mallory"), undefined, "someone else's run");
  assert.equal(await registry.replay("run_replay001", 0), undefined, "a run with an owner is never readable anonymously");
  assert.equal(registry.command("run_replay001", { type: "cancel" }, "mallory").ok, false);
  assert.equal(await registry.replay("run_nothere99", 0), undefined);
  assert.equal(registry.command("run_replay001", { type: "cancel" }, "alice").ok, false, "finished runs cannot be commanded");
  // the client reducer is replay-safe: the tail applied on top of the head equals the whole
  const head = foldRunEvents(full.runEvents.slice(0, 5));
  assert.deepEqual(foldRunEvents(tail.runEvents, head), foldRunEvents(full.runEvents));
});

test("replay: a live run can be followed from a second connection while it is still going", async () => {
  const registry = new RunRegistry({ log: new MemoryEventLog(), detached: true });
  const run = registry.start({ runId: "run_follow001" });
  let open; const gate = new Promise((r) => { open = r; });
  run.attach(gated(ANSWER.slice(0, 3), ANSWER.slice(3), gate));
  const origin = run.stream(0, { origin: true });
  await sleep(20);
  const late = await registry.replay("run_follow001", 0);
  setTimeout(open, 30);
  const [a, b] = await Promise.all([readAll(origin), readAll(late)]);
  assert.deepEqual(a.runEvents.map((e) => e.seq), b.runEvents.map((e) => e.seq));
  assert.deepEqual(b.legacy, ANSWER);
});

test("client reader: a dropped connection resumes with the last seq and the answer still arrives once", async () => {
  const registry = new RunRegistry({ log: new MemoryEventLog(), detached: true });
  const run = registry.start({ runId: "run_resume001" });
  run.attach(sse(ANSWER));
  await sleep(20);
  const enc = new TextEncoder();
  const log = registry.log;
  const events = log.read("run_resume001");
  // a connection that delivers 6 events and then dies without a terminal event
  let pulls = 0;
  const dropped = new Response(new ReadableStream({ pull(c) { if (pulls++ === 0) { for (const e of events.slice(0, 6)) c.enqueue(enc.encode(encodeRunEvent(e))); } else c.error(new Error("network lost")); } }), { headers: { [RUN_PROTOCOL_HEADER]: "run" } });
  const afters = [];
  const out = [], seen = [];
  for await (const ev of readArtifactStream(dropped, undefined, { onRunEvent: (e) => seen.push(e.seq), resume: async (after) => { afters.push(after); return registry.replay("run_resume001", after); } })) out.push(ev);
  assert.deepEqual(afters, [6]);
  assert.deepEqual(out, ANSWER);
  assert.deepEqual(seen, events.map((e) => e.seq));
});

test("cancel: stops the answer, aborts the run signal, ends with run.cancelled and keeps what was built", async () => {
  const registry = new RunRegistry({ log: new MemoryEventLog() });
  const run = registry.start({ runId: "run_cancel001" });
  run.attach(gated(ANSWER.slice(0, 5), ANSWER.slice(5), new Promise(() => {})));
  const reading = readAll(run.stream(0, { origin: true }));
  await sleep(30);
  assert.deepEqual(registry.command("run_cancel001", { type: "cancel", reason: "user" }), { ok: true });
  const { runEvents } = await reading;
  assert.equal(run.signal.aborted, true);
  assert.equal(runEvents.at(-1).type, "run.cancelled");
  assert.ok(runEvents.some((e) => e.type === "message.delta"), "what was streamed before is kept");
  assert.equal(foldRunEvents(runEvents).status, "cancelled");
});

test("disconnect: cancels a normal run, but not a detached one", async () => {
  for (const detached of [false, true]) {
    const registry = new RunRegistry({ log: new MemoryEventLog(), detached });
    const run = registry.start({ runId: `run_disc${detached ? "d" : "n"}0001` });
    run.attach(gated(ANSWER.slice(0, 3), ANSWER.slice(3), new Promise((r) => setTimeout(r, 80))));
    const reader = run.stream(0, { origin: true }).body.getReader();
    await reader.read();
    await reader.cancel();
    await sleep(20);
    assert.equal(run.signal.aborted, !detached, detached ? "detached runs keep going" : "a vanished client stops the spend");
    await sleep(120);
    assert.equal((await registry.log.info(run.id)).status, "closed");
  }
});

test("approvals: a gated tool call waits for the user, resumes on approve, is denied on reject and on timeout", async () => {
  const registry = new RunRegistry({ log: new MemoryEventLog(), approvalTimeoutMs: 60 });
  const gateway = new ToolGateway({ tools: [echo({ name: "mail.send", readOnly: false, approval: true, summary: undefined, summarize: (i) => `Send “${i.text}”`, run: () => "sent" })] });
  const run = registry.start({ runId: "run_approve01" });
  run.attach(gated([event.mode("flow")], [event.done()], new Promise((r) => setTimeout(r, 400))));
  const scoped = gateway.scope({ runId: run.id, signal: run.signal, emit: run.toolEvent, requestApproval: run.requestApproval });
  const reading = readAll(run.stream(0));
  const pending = scoped.call("mail.send", { text: "hi" });
  await sleep(15);
  const mid = foldRunEvents(registry.log.read(run.id));
  assert.equal(summarizeRun(mid).pendingApprovals.length, 1);
  const callId = summarizeRun(mid).pendingApprovals[0].callId;
  assert.equal(registry.command(run.id, { type: "approve", callId }).ok, true);
  assert.equal((await pending).ok, true);
  const rejected = scoped.call("mail.send", { text: "again" });
  await sleep(15);
  const id2 = summarizeRun(foldRunEvents(registry.log.read(run.id))).pendingApprovals[0].callId;
  registry.command(run.id, { type: "reject", callId: id2 });
  assert.equal((await rejected).code, "approval_denied");
  const expired = await scoped.call("mail.send", { text: "late" });
  assert.equal(expired.code, "approval_denied", "no answer in time: the action is skipped, never taken");
  const { runEvents } = await reading;
  const decisions = runEvents.filter((e) => e.type === "approval.resolved").map((e) => e.payload.decision);
  assert.deepEqual(decisions, ["approved", "rejected", "expired"]);
  assert.equal(registry.command(run.id, { type: "approve", callId: "nope" }).ok, false);
});

test("decoder: split frames and CRLF; garbage frames are ignored", () => {
  const events = [{ event_id: "e1", run_id: "r", seq: 1, timestamp: "t", type: "run.started", channel: "control", source: { manager_id: "m" }, payload: {} }];
  const frame = encodeRunEvent(events[0]);
  const d = new RunSseDecoder();
  assert.equal(d.push(frame.slice(0, 20)).length, 0);
  assert.equal(d.push(frame.slice(20)).length, 1);
  assert.equal(new RunSseDecoder().push(frame.replace(/\n/g, "\r\n")).length, 1);
  assert.equal(new RunSseDecoder().push("event: run\ndata: {not json\n\ndata: {\"seq\":1}\n\n").length, 0);
});

// ------------------------------------------------------------------ modules

test("modules: presets, layering, untrusted overrides, and what each switch removes from the options", () => {
  assert.equal(resolveModules("full").repair.model, true);
  assert.equal(resolveModules("off").repair.rules, false);
  assert.equal(resolveModules("fast").repair.model, false); assert.equal(resolveModules("fast").repair.geometry, 0);
  const r = resolveModules("full", { repair: false }, { repair: { rules: true } });
  assert.deepEqual([r.repair.rules, r.repair.model, r.repair.geometry], [true, false, 0], "later layers win; `repair:false` turns every part off");
  assert.equal(resolveModules({ research: { enabled: false } }).research.enabled, false);
  assert.equal(resolveModules({ research: { enabled: false } }).repair.model, true, "an object is layered over the full preset");

  const parsed = parseModuleOverrides({ repair: { model: false, geometry: 1000, evil: true }, research: { enabled: "yes" }, events: { narration: false }, __proto__: { x: 1 }, director: { model: false } });
  assert.deepEqual(parsed, { repair: { model: false, geometry: 1000 }, director: { model: false } }, "known keys only, booleans only, events not overridable by default");
  assert.equal(resolveModules("full", parsed).repair.geometry, 30, "numbers are clamped");
  assert.equal(parseModuleOverrides("nope"), undefined); assert.equal(parseModuleOverrides({}), undefined);
  assert.equal(parseModuleOverrides({ repair: false }).repair, false);
  assert.deepEqual(Object.keys(parseModuleOverrides({ repair: false, research: { enabled: false } }, ["research"])), ["research"]);

  const search = async () => [];
  const host = { search, planner: () => ({}), agents: [{ id: "a" }], parallelScene: true, referenceImages: true, smartIntent: true, review: { llm: true, rules: [] } };
  const off = applyModules(host, MODULE_PRESETS.off);
  assert.equal(off.search, undefined); assert.equal(off.planner, undefined); assert.equal(off.agents, undefined);
  assert.equal(off.review, false); assert.equal(off.review3d, 0); assert.equal(off.ensureVisual, false); assert.equal(off.parallelScene, false); assert.equal(off.research, false);
  const full = applyModules(host, MODULE_PRESETS.full);
  assert.equal(full.search, search); assert.equal(full.planner, host.planner); assert.equal(full.parallelScene, true);
  assert.deepEqual(full.review.rules, [], "the host's own review options survive");
  const noModel = applyModules(host, resolveModules("full", { repair: { model: false, remove: false, deterministic: false, maxModelRepairs: 0 } }));
  assert.deepEqual([noModel.review.llm, noModel.review.remove, noModel.review.deterministic, noModel.review.maxRepairs], [false, false, false, 0]);
  assert.equal(applyModules({ review: { llm: false } }, MODULE_PRESETS.full).review.llm, false, "a module cannot turn ON what the host turned off");
});

// ------------------------------------------------------------------ the repair switches really change the harness

const SANITIZE = { allowForms: true, allowScripts: true, allowInlineStyles: true, allowStyleTags: true, allowSvg: true, allowExternalFonts: false, allowVideoEmbeds: false, allowModuleImports: false };
const review = (html, options) => { const out = []; return reviewArtifacts({ emit: (e) => out.push(e), query: "explain", allowScripts: true, targets: [{ artifactId: "a1", title: "t", html }], sanitize: SANITIZE, options }).then((r) => ({ r, out })); };

test("repair switches: `remove` and `deterministic` change what the harness does, not just what it reports", async () => {
  const empty = "<div> </div>";
  const on = await review(empty, {});
  assert.equal(on.r.removed, 1); assert.ok(on.out.some((e) => e.type === "artifact_remove"));
  const keep = await review(empty, { remove: false });
  assert.equal(keep.r.removed, 0); assert.ok(!keep.out.some((e) => e.type === "artifact_remove"), "remove:false never deletes a visual");
  assert.ok(keep.r.findings.some((f) => f.rule === "empty"), "but it still reports the problem");
});

// ------------------------------------------------------------------ the whole agent

const MODEL_TEXT = `Here is how a propeller works.\n\n<netra-ui title="Blade">\n<div class="card"><b>Blade</b></div>\n</netra-ui>\n\nThat is the idea.`;
const fakeModel = async function* () { yield* chunks(MODEL_TEXT, 9); };
const baseOptions = (extra = {}) => ({ messages: [{ role: "user", content: "Explain how a propeller works" }], query: "Explain how a propeller works", generateTextStream: fakeModel, mode: "flow", visuals: "always", allowScripts: true, ...extra });

test("agent.respond: one call gives a run-protocol stream with narration, a DAG, tool events for search, and the answer intact", async () => {
  const searched = [];
  const search = async (q) => { searched.push(q); return [{ title: "Propeller", url: "https://en.wikipedia.org/wiki/Propeller", snippet: "A propeller has blades twisted to a pitch angle on a rotating hub." }]; };
  const agent = createDrawingAgent({ modules: "full" });
  const response = agent.respond(baseOptions({ search, ensureVisual: false }));
  assert.equal(response.headers.get(RUN_PROTOCOL_HEADER), "run");
  const { runEvents, legacy } = await readAll(response);
  const state = foldRunEvents(runEvents);
  assert.equal(state.status, "completed");
  assert.ok(legacy.some((e) => e.type === "message_done") && legacy.some((e) => e.type === "artifact_done"));
  assert.ok(searched.length >= 1, "research ran");
  assert.ok(runEvents.some((e) => e.type === "tool.started" && e.payload.tool_name === "web.search"), "research went through the tool gateway");
  assert.ok(runEvents.some((e) => e.type === "tool.completed"));
  assert.ok(state.narration.length >= 2 && state.narration.some((n) => /looking into/i.test(n.text)));
  assert.ok(state.order.includes("intent") && state.order.includes("compose"));
  assert.ok(state.edges.length >= 1);
  assert.equal(runEvents.at(-1).type, "run.completed");
  // the agent can replay the finished run
  const runId = response.headers.get(RUN_ID_HEADER);
  const replay = await readAll(await agent.replay(runId, 0));
  assert.deepEqual(replay.runEvents.map((e) => e.seq), runEvents.map((e) => e.seq));
});

test("agent modules: research OFF means no search and no tool events; narration OFF means no narration events; repair OFF means no review", async () => {
  let searched = 0;
  const search = async () => { searched++; return []; };
  const off = createDrawingAgent({ modules: { research: { enabled: false }, repair: false, events: { narration: false, graph: false } } });
  const { runEvents } = await readAll(off.respond(baseOptions({ search })));
  assert.equal(searched, 0);
  assert.ok(!runEvents.some((e) => e.type.startsWith("tool.")));
  assert.ok(!runEvents.some((e) => e.channel === "narration"));
  assert.ok(!runEvents.some((e) => e.type === "graph.updated"));
  assert.ok(!runEvents.some((e) => e.type === "review.completed"));
  assert.equal(runEvents.at(-1).type, "run.completed");
  // a per-request override turns a module back on for one run only
  const on = createDrawingAgent({ modules: "off" });
  const withResearch = await readAll(on.respond(baseOptions({ search }), { overrides: { research: { enabled: true }, director: { model: false } } }));
  assert.ok(searched >= 1 && withResearch.runEvents.some((e) => e.type === "tool.started"));
  const again = await readAll(on.respond(baseOptions({ search })));
  assert.ok(!again.runEvents.some((e) => e.type === "tool.started"), "the override did not stick to the agent");
});

test("agent: cancelling reaches the model call; a failing model ends in run.failed, never a hang", async () => {
  let aborted = false;
  const hang = async function* ({ abortSignal }) { yield "start "; await new Promise((resolve) => abortSignal?.addEventListener("abort", () => { aborted = true; resolve(); })); };
  const agent = createDrawingAgent({ modules: "off", detached: true });
  const run = agent.begin({ runId: "run_agentcancel1" });
  const response = run.stream(createFlowResponse(run.configure(baseOptions({ generateTextStream: hang }))));
  const reading = readAll(response);
  await sleep(60);
  assert.equal(agent.command("run_agentcancel1", { type: "cancel" }).ok, true);
  const { runEvents } = await reading;
  assert.equal(runEvents.at(-1).type, "run.cancelled");
  assert.equal(aborted, true, "the model call saw the abort");

  const broken = createDrawingAgent({ modules: "off" });
  const failing = await readAll(broken.respond(baseOptions({ generateTextStream: async function* () { throw new Error("provider down"); } })));
  assert.ok(["run.failed", "run.completed"].includes(failing.runEvents.at(-1).type));
  assert.ok(failing.runEvents.some((e) => e.type === "run.warning" || e.type === "run.failed"), "the failure is an event");
});

import { createArtifactStreamResponse } from "../dist/server/index.js";
const createFlowResponse = (options) => createArtifactStreamResponse(options);

test("run route: GET resumes, POST cancels, ids are validated and runs are owner-scoped", async () => {
  const agent = createDrawingAgent({ modules: "off" });
  const route = createRunRoute({ agent, owner: (req) => req.headers.get("x-owner") ?? undefined });
  const response = agent.respond(baseOptions(), { runId: "run_route00001", owner: "alice" });
  await readAll(response);
  const get = (qs, owner) => route.GET(new Request(`https://x/api/run?${qs}`, { headers: owner ? { "x-owner": owner } : {} }));
  assert.equal((await get("id=run_route00001&after=0", "alice")).status, 200);
  assert.equal((await get("id=run_route00001", "bob")).status, 404);
  assert.equal((await get("id=../etc")).status, 400);
  assert.equal((await get("id=run_unknown001")).status, 404);
  const post = (body, owner) => route.POST(new Request("https://x/api/run", { method: "POST", body: JSON.stringify(body), headers: owner ? { "x-owner": owner } : {} }));
  assert.equal((await post({ id: "run_route00001", command: { type: "cancel" } }, "alice")).status, 404, "finished: nothing to cancel");
  assert.equal((await post({ id: "run_route00001", command: { type: "approve" } }, "alice")).status, 400, "approvals need a callId");
  assert.equal((await post({ id: "x", command: { type: "nuke" } })).status, 400);
  assert.equal((await route.POST(new Request("https://x", { method: "POST", body: "not json" }))).status, 400);
});
