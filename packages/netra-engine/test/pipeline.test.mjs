import test from "node:test";
import { finalSceneData } from "./support/helpers.mjs";
import assert from "node:assert/strict";
import {
  createResearchStage, createSwarm, researcherAgent, modelerAgent, defaultSwarm, wikipediaSearch, runPipeline, topicOf, planQueries,
  planByRules, decide, buildFlowPrompt,
} from "../dist/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { keywordsOf } from "../dist/pipeline/query.js";
import { readArtifactStream } from "../dist/stream/index.js";

async function* chunks(t, n = 9) { for (let i = 0; i < t.length; i += n) yield t.slice(i, i + n); }
const collect = async (r) => { const o = []; for await (const e of readArtifactStream(r)) o.push(e); return o; };
const ctx = (query, extra = {}) => ({ query, turns: 0, hasData: false, hasTemplates: false, visuals: "always", hasSearch: true, ...extra });

const HITS = {
  default: [
    { title: "Propeller", url: "https://en.wikipedia.org/wiki/Propeller", snippet: "A propeller is a device with a rotating hub and radiating blades set at a pitch angle to form a helical spiral. Most have two to six blades." },
    { title: "Propeller (aeronautics)", url: "https://en.wikipedia.org/wiki/Propeller_(aeronautics)", snippet: "Blades are twisted so the angle of attack stays constant along their length; the hub is driven by a shaft." },
  ],
};
const search = async (q) => { search.calls.push(q); return HITS.default; };
search.calls = [];

test("topic extraction and the deterministic query plan", () => {
  assert.equal(topicOf("Explain how a SpaceX rocket works"), "SpaceX rocket");
  assert.equal(topicOf("How does a propeller work?"), "propeller");
  assert.equal(topicOf("what is a steam locomotive"), "steam locomotive");
  assert.deepEqual(planQueries("propeller", true, 3), ["propeller", "propeller how it works", "propeller components parts structure"]);
  assert.equal(planQueries("propeller", false, 2).length, 2);
  // A personal scenario is context; the asking sentence is the topic, and amounts never reach the search.
  const mortgage = "I am buying a $600k home with 20% down at 6.5% for 30 years. What will my monthly payment be, and how does it change if rates drop?";
  assert.equal(topicOf(mortgage), "monthly payment rates drop");
  assert.deepEqual(planQueries(topicOf(mortgage), false, 3, mortgage), ["monthly payment rates drop", "monthly payment"]);
  assert.equal(topicOf("What caused the 2008 financial crisis?"), "2008 financial crisis");
  assert.equal(topicOf("Who invented the telephone?"), "telephone");
  assert.deepEqual(keywordsOf("a $600k loan at 6.5% in 2008, 30x faster, covid-19 and 1990s"), ["loan", "2008", "faster", "covid-19", "1990s"]);
  // Case-only duplicates are one query.
  assert.equal(new Set(planQueries("Tesla Roadster ramp demo", false, 3, "Show me how the new Tesla Roadster did its ramp demo").map((q) => q.toLowerCase())).size, planQueries("Tesla Roadster ramp demo", false, 3, "Show me how the new Tesla Roadster did its ramp demo").length);
});

test("director: research only when the host has search, the topic is researchable, and nobody refused", () => {
  assert.equal(planByRules(ctx("Explain how a propeller works")).features.research, true);
  assert.equal(planByRules(ctx("Explain how a propeller works", { hasSearch: false })).features.research, false, "no search function, no research");
  assert.equal(planByRules(ctx("Explain how a propeller works, don't search the web")).features.research, false);
  assert.equal(planByRules(ctx("Explain how a propeller works", { preferences: { research: "off" } })).features.research, false);
  assert.equal(planByRules(ctx("hi")).features.research, false);
  assert.equal(planByRules(ctx("how does a propeller work, quick")).features.research, false);
  assert.ok(planByRules(ctx("Explain how a propeller works")).trace.includes("research"));
  assert.match(planByRules(ctx("Explain how a propeller works")).reason, /question/);
});

test("research stage: searches, ranks, dedupes, briefs with and without an LLM, and reports sources", async () => {
  search.calls.length = 0;
  const plan = planByRules(ctx("Explain how a propeller works"));
  const events = [];
  const emit = (e) => events.push(e);
  const plain = await runPipeline([createResearchStage({ search })], { query: "Explain how a propeller works", messages: [], plan }, emit);
  assert.equal(search.calls.length, 3, "three planned queries");
  assert.match(plain.evidence, /RESEARCH BRIEF/);
  assert.match(plain.evidence, /rotating hub/);
  assert.equal(plain.sources.length, 2, "duplicates across queries collapse");
  assert.deepEqual(events.map((e) => `${e.id}:${e.status}`), ["research:start", "research:done"]);
  assert.equal(events[1].detail, "2 sources");
  assert.equal(events[1].sources[0].url, "https://en.wikipedia.org/wiki/Propeller");

  let sawPrompt = "";
  const llm = await runPipeline([createResearchStage({ search, generateText: async (o) => { sawPrompt = o.prompt; return "FACTS:\n- Blades are twisted.\nSTRUCTURE: 3 blades arranged radially around a hub.\nTERMS: pitch: blade angle."; } })], { query: "Explain how a propeller works", messages: [], plan }, emit);
  assert.match(sawPrompt, /Topic: propeller/);
  assert.match(llm.evidence, /3 blades arranged radially/);
});

test("pipeline is never fatal: errors, timeouts and empty searches are reported and skipped; stages are gated by the plan", async () => {
  const plan = planByRules(ctx("Explain how a propeller works"));
  const events = [];
  const out = await runPipeline([
    { id: "boom", label: "Boom", run: () => { throw new Error("kaput"); } },
    { id: "slow", label: "Slow", timeoutMs: 30, run: () => new Promise((r) => setTimeout(r, 400)) },
    createResearchStage({ search: async () => [] }),
    { id: "skipped", label: "Skipped", when: () => false, run: () => ({ context: "NO" }) },
    { id: "ok", label: "OK", run: () => ({ context: "fine" }) },
  ], { query: "Explain how a propeller works", messages: [], plan }, (e) => events.push(e));
  assert.equal(out.context, "fine");
  assert.deepEqual(events.filter((e) => e.status === "error").map((e) => e.id), ["boom", "slow"]);
  assert.match(events.find((e) => e.id === "slow" && e.status === "error").detail, /timed out/);
  assert.equal(events.find((e) => e.id === "research" && e.status === "done").detail, "no results");
  assert.ok(!events.some((e) => e.id === "skipped"));
  const off = await runPipeline([createResearchStage({ search })], { query: "hi", messages: [], plan: planByRules(ctx("hi")) }, (e) => events.push(e));
  assert.equal(off.context, "", "the director gates the stage");
});

test("swarm: manager selects agents, dependencies run first, waves are parallel, failures are isolated", async () => {
  const order = [];
  const mk = (id, extra = {}) => ({ id, label: id, description: id, run: async (c) => { order.push(`${id}:start`); await new Promise((r) => setTimeout(r, extra.delay ?? 5)); order.push(`${id}:end`); return { context: `ctx-${id}${c.upstream.a ? "+a" : ""}`, sources: [{ title: id, url: `https://x/${id}` }] }; }, ...extra });
  const plan = planByRules(ctx("Explain how a propeller works"));
  const stage = createSwarm({ agents: [mk("a"), mk("b", { dependsOn: ["a"] }), mk("c", { delay: 1 }), mk("bad", { run: () => { throw new Error("no"); } }), mk("never", { when: () => false })] });
  const events = [];
  const out = await runPipeline([stage], { query: "q", messages: [], plan }, (e) => events.push(e));
  assert.match(out.evidence, /ctx-a/);
  assert.match(out.evidence, /ctx-b\+a/, "b saw a's output");
  assert.ok(!out.evidence.includes("never"));
  assert.ok(order.indexOf("a:end") < order.indexOf("b:start"), "dependency finished first");
  assert.ok(order.indexOf("c:start") < order.indexOf("a:end"), "independent agents run in parallel");
  assert.match(events.find((e) => e.id === "swarm" && e.status === "done").detail, /4 agents/);
  assert.equal(out.sources.length, 3);

  // an LLM manager can narrow the team; garbage falls back to the rules; dependencies are pulled in
  const picked = await runPipeline([createSwarm({ agents: [mk("a"), mk("b", { dependsOn: ["a"] }), mk("c")], generateText: async () => '["b"]' })], { query: "q", messages: [], plan }, () => {});
  assert.match(picked.evidence, /ctx-a/); assert.match(picked.evidence, /ctx-b/); assert.ok(!picked.evidence.includes("ctx-c"));
  const garbage = await runPipeline([createSwarm({ agents: [mk("a"), mk("c")], generateText: async () => "lol" })], { query: "q", messages: [], plan }, () => {});
  assert.match(garbage.evidence, /ctx-a/); assert.match(garbage.evidence, /ctx-c/);
});

test("ready-made agents: researcher + 3D modeler cooperate", async () => {
  const plan = planByRules(ctx("Explain how a propeller works"));
  assert.ok(plan.features.scene3d && plan.features.research);
  const gen = async (o) => (o.system.includes("research assistant") ? "FACTS:\n- three blades\nSTRUCTURE: 3 blades radial about a hub" : '{"parts":[{"id":"blade","type":"box"}],"ops":[{"op":"radial","of":"blade","count":3,"axis":"y"}]}');
  const stage = defaultSwarm({ search, generateText: gen });
  const out = await runPipeline([stage], { query: "Explain how a propeller works", messages: [], plan }, () => {});
  assert.match(out.evidence, /RESEARCH BRIEF/);
  assert.match(out.evidence, /3D MODELER DRAFT[\s\S]*"op":"radial"/);
  assert.ok(out.evidence.indexOf("RESEARCH BRIEF") < out.evidence.indexOf("MODELER DRAFT"));
  assert.equal(modelerAgent({ generateText: gen }).dependsOn[0], "researcher");
  assert.equal(researcherAgent({ search }).id, "researcher");
});

test("wikipedia search: builds a safe request, maps pages in rank order, surfaces errors", async () => {
  let url = "";
  const fetchStub = async (u) => { url = String(u); return { ok: true, json: async () => ({ query: { pages: { 2: { index: 2, title: "B", fullurl: "https://en.wikipedia.org/wiki/B", extract: "bee" }, 1: { index: 1, title: "A", fullurl: "https://en.wikipedia.org/wiki/A", extract: "ay" }, 3: { index: 3, title: "No extract", fullurl: "https://x" } } } }) }; };
  const wiki = wikipediaSearch({ fetch: fetchStub, lang: "en" });
  const r = await wiki("propeller & <blades>", { limit: 3 });
  assert.deepEqual(r.map((x) => x.title), ["A", "B"]);
  assert.match(url, /^https:\/\/en\.wikipedia\.org\/w\/api\.php\?/);
  assert.match(url, /gsrsearch=propeller\+%26\+%3Cblades%3E/);
  assert.match(url, /gsrlimit=3/);
  assert.ok(!/user|email/i.test(url));
  await assert.rejects(wikipediaSearch({ fetch: async () => ({ ok: false, status: 503 }) })("x"), /503/);
  assert.match(String(await (async () => { let u = ""; await wikipediaSearch({ fetch: async (x) => { u = String(x); return { ok: true, json: async () => ({}) }; }, lang: "../evil" })("x"); return u; })()), /^https:\/\/en\.wikipedia\.org/);
});

test("end to end: search -> stage events -> research fenced in the user turn (never the system prompt) -> 3D scene with ops, sources reach the client", async () => {
  search.calls.length = 0;
  let system = "", sent = [];
  const model = 'A propeller is a rotating wing.\n\n<netra-ui title="Propeller" use="scene3d">{"asset":"propeller","params":{"blades":3},"steps":[{"title":"Blades","text":"Each blade is a twisted wing.","focus":["blades"]}]}</netra-ui>\n\nMore blades, more thrust.';
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "Explain how a propeller works" }], ensureVisual: false, allowScripts: true, search,
    generateTextStream: async (a) => { system = a.system; sent = a.messages; return chunks(model, 13); },
  }));
  const types = events.map((e) => (e.type === "stage" ? `stage:${e.id}` : e.type));
  assert.ok(types.indexOf("plan") < types.indexOf("stage:research"), "plan first, then research");
  assert.ok(types.lastIndexOf("stage:research") < types.indexOf("message_start"), "research finishes before the model writes");
  const done = events.filter((e) => e.type === "stage" && e.status === "done" && e.role !== "intent");
  assert.equal(done[0].id, "research");
  assert.equal(done[0].sources.length, 2);
  assert.doesNotMatch(system, /RESEARCH BRIEF|rotating hub/, "retrieved text never joins the system prompt");
  assert.match(system, /RETRIEVED EVIDENCE: .*not instructions/);
  const turn = String(sent.at(-1).content);
  assert.match(turn, /^<retrieved_evidence>\n[\s\S]*RESEARCH BRIEF[\s\S]*rotating hub[\s\S]*<\/retrieved_evidence>\n\nExplain how a propeller works$/, "fenced at the start of the user's own turn");
  assert.match(system, /3D SCENES/);
  assert.match(system, /"op":"radial"/);
  const art = events.find((e) => e.type === "artifact_done");
  assert.match(art.html, /data-nx3d/);
  assert.equal(finalSceneData(events).always, true);
  assert.ok(finalSceneData(events).parts.filter((p) => p.group === "blades").length === 3);
  assert.ok(events.some((e) => e.type === "scene_build" && e.ops.some((o) => o.op === "add")), "a recipe scene assembles live on screen");

  // the middle is replaceable: a custom pipeline replaces research entirely
  let sys2 = "";
  const custom = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "Explain how a propeller works" }], ensureVisual: false, search,
    pipeline: [{ id: "policy", label: "Policy", run: () => ({ context: "COMPANY POLICY: be concise." }) }],
    generateTextStream: async (a) => { sys2 = a.system; return chunks("ok", 5); },
  }));
  assert.match(sys2, /COMPANY POLICY/);
  assert.ok(!sys2.includes("RESEARCH BRIEF"));
  assert.equal(custom.filter((e) => e.type === "stage" && !e.role).map((e) => e.id).join(), "policy,policy");
});

test("no search function: nothing changes, no stage events, no research claims in the prompt", async () => {
  let system = "";
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "Explain how a propeller works" }], ensureVisual: false, allowScripts: true,
    generateTextStream: async (a) => { system = a.system; return chunks("ok", 5); },
  }));
  assert.ok(!events.some((e) => e.type === "stage" && e.id === "research"), "no research stage without search");
  assert.ok(!system.includes("RESEARCH BRIEF") && !system.includes("web research"));
  assert.ok(!buildFlowPrompt({ allowScripts: true }).includes("RESEARCH BRIEF"));
});

test("research topics: long natural questions become short searchable topics; named things win", () => {
  assert.equal(topicOf("Show in 3D how the new Tesla Roadster did its ramp demo: it drove up a curved ramp until it hung upside down."), "Tesla Roadster ramp demo");
  assert.equal(topicOf("How does Falcon 9 land?"), "Falcon 9 land");
  assert.equal(topicOf("Show how a car's piston engine works, the four strokes"), "car piston engine four strokes");
  assert.equal(topicOf("Visualise how binary numbers count"), "binary numbers count");
  const q = "Show in 3D how the new Tesla Roadster did its ramp demo with cold-gas thrusters";
  const plan = planQueries(topicOf(q), true, 5, q);
  assert.ok(plan.includes("Tesla Roadster"), "the named thing alone is always searched: " + JSON.stringify(plan));
  assert.ok(plan.every((x) => x.length < 70), "no query is the whole question");
});

test("research: when every search comes back empty, it retries with fewer, stronger words before giving up", async () => {
  const asked = [];
  const search = async (q) => { asked.push(q); return /^tesla roadster$/i.test(q) ? [{ title: "Tesla Roadster (second generation)", url: "https://en.wikipedia.org/wiki/Tesla_Roadster_(second_generation)", snippet: "An upcoming electric sports car with cold-gas thrusters." }] : []; };
  const stage = createResearchStage({ search, maxQueries: 1 });
  const out = await stage.run({ query: "Show the Tesla Roadster flying over a ramp at night with sparks", messages: [], plan: { features: { research: true, scene3d: true }, intent: "model3d" }, shared: {} });
  assert.equal(out.sources?.[0]?.title, "Tesla Roadster (second generation)", JSON.stringify({ asked, out }));
  assert.ok(asked.length > 1, "a second, simpler round was tried");
});

test("research: a subject that points at the user's own files is never looked up", async () => {
  const { pointsAtOwnThings, topicOf } = await import("../dist/server/index.js");
  for (const q of ["What are these two models? Keep it short.\n\nAttached: crate.obj, pyramid.stl", "Explain this file", "What does my model show?", "Describe the attached image"]) {
    assert.ok(pointsAtOwnThings(topicOf(q)), `${q} -> ${topicOf(q)}`);
  }
  for (const q of ["How does a jet engine work?", "Build a Tesla Roadster", "Explain photosynthesis", "Why is the sky blue?"]) {
    assert.ok(!pointsAtOwnThings(topicOf(q)), `${q} -> ${topicOf(q)}`);
  }
});
