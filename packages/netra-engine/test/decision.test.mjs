import test from "node:test";
import assert from "node:assert/strict";
import {
  planByRules, resolvePlan, decide, planToDirection, decisionGraphMermaid, decisionRulesMarkdown, DECISION_RULES,
  buildFlowPrompt, buildBuiltinCatalog,
} from "../dist/index.js";
import { layoutGuard, buildSrcDoc } from "../dist/iframe/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";

const ctx = (query, extra = {}) => ({ query, turns: 0, hasData: false, hasTemplates: false, visuals: "always", ...extra });
async function* chunks(t, n = 9) { for (let i = 0; i < t.length; i += n) yield t.slice(i, i + n); }
const collect = async (r) => { const o = []; for await (const e of readArtifactStream(r)) o.push(e); return o; };

test("graph: every rule has an id, a reason and a unique id; vetoes run last", () => {
  const ids = DECISION_RULES.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const r of DECISION_RULES) { assert.ok(r.why.length > 10, r.id); assert.equal(typeof r.when, "function"); }
  const order = [...DECISION_RULES].sort((a, b) => a.priority - b.priority).map((r) => r.priority);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.match(decisionGraphMermaid(), /^flowchart TD/);
  assert.match(decisionRulesMarkdown(), /\| 100 \| `veto-plain`/);
});

test("graph: 'explain' earns narration only on sequential topics, and only when not quick", () => {
  assert.equal(planByRules(ctx("Explain how bubble sort works")).features.narrate, true);
  assert.equal(planByRules(ctx("Walk me through how TCP handshakes work")).features.narrate, true);
  assert.equal(planByRules(ctx("Explain why the sky is blue")).features.narrate, false, "a plain concept is not a sequence");
  assert.equal(planByRules(ctx("How does bubble sort work? quick answer")).features.narrate, false, "quick vetoes the walkthrough");
  assert.equal(planByRules(ctx("bubble sort")).features.narrate, false, "no explain intent, no playback");
  const p = planByRules(ctx("Explain how quicksort works"));
  assert.equal(p.motion, "step-through");
  assert.match(p.trace.join(","), /narrated-explanation/);
  assert.match(planToDirection(p), /NX\.story/);
});

test("graph: charts follow data intent; scenes only on atmosphere or UI requests", () => {
  assert.equal(planByRules(ctx("show revenue growth over time")).features.charts, true);
  assert.equal(planByRules(ctx("market share breakdown of browsers")).features.charts, true);
  assert.equal(planByRules(ctx("Why is the sky blue?")).features.charts, false);
  assert.equal(planByRules(ctx("Why is the sky blue?")).features.scenes, false);
  assert.equal(planByRules(ctx("Describe a beautiful sunrise")).features.scenes, true);
  assert.equal(planByRules(ctx("build me a pricing page")).features.scenes, true);
});

test("vetoes: 'no animations' is honoured now AND on later turns; narration and scenes die with motion", () => {
  const now = planByRules(ctx("Explain bubble sort but no animations please"));
  assert.equal(now.features.motion, "none");
  assert.equal(now.features.narrate, false);
  assert.equal(now.visual, "static", "still shows a picture, just not a moving one");
  assert.match(planToDirection(now), /NO animation/);
  const later = planByRules(ctx("Now explain quicksort", { history: ["Explain bubble sort but no animations please"], turns: 1 }));
  assert.equal(later.features.motion, "none", "sticky across the conversation");
  assert.equal(later.features.narrate, false);
  const text = planByRules(ctx("Explain recursion, text only"));
  assert.equal(text.visual, "none");
  assert.deepEqual(Object.values(text.features).filter((v) => v === true), []);
  assert.equal(planByRules(ctx("Explain TCP, no follow-ups")).features.followUps, false);
});

test("host preferences beat the graph; 'on' leans in without overriding user refusals", () => {
  assert.equal(planByRules(ctx("Explain bubble sort", { preferences: { animation: "off" } })).features.motion, "none");
  assert.equal(planByRules(ctx("Explain bubble sort", { preferences: { narrate: "off" } })).features.narrate, false);
  assert.equal(planByRules(ctx("Explain bubble sort", { preferences: { visuals: "off" } })).visual, "none");
  assert.equal(planByRules(ctx("Explain the water cycle", { preferences: { narrate: "on" } })).features.narrate, true);
  assert.equal(planByRules(ctx("Explain the water cycle, no animations", { preferences: { narrate: "on" } })).features.narrate, false, "user refusal still wins");
  assert.equal(planByRules(ctx("What is a mutex?", { preferences: { animation: "on" } })).visual, "animated");
});

test("greetings and chit-chat stay plain; the always-policy never overrides a refusal", () => {
  for (const q of ["hi", "thanks!", "ok"]) assert.equal(planByRules(ctx(q)).visual, "none", q);
  assert.notEqual(planByRules(ctx("What is a mutex?")).visual, "none");
  assert.equal(planByRules(ctx("what is a mutex? text only", { visuals: "always" })).visual, "none");
  assert.equal(decide(ctx("long chat explain bubble sort", { turns: 12 })).features.narrate, false, "deep in a chat: substance over ceremony");
});

test("a model planner decides, refusals included; the keyword reading is only the offline fallback; host preferences still win", async () => {
  const ok = await resolvePlan(ctx("Explain TCP"), () => ({ features: { scenes: true } }));
  assert.equal(ok.features.scenes, true);
  assert.equal(ok.features.narrate, true);
  // what the user declined is what the planner read, in any language; the vetoes apply to that reading
  const refused = await resolvePlan(ctx("Explain TCP, no visuals"), () => ({ visual: "animated", declined: ["visuals"] }));
  assert.equal(refused.visual, "none");
  assert.equal(refused.reason, "the user does not want visuals");
  const still = await resolvePlan(ctx("Explique TCP, sans animation"), () => ({ visual: "animated", motion: "step-through", declined: ["animation"] }));
  assert.equal(still.motion, "none");
  assert.notEqual(still.visual, "none");
  // a keyword match never overrules the planner's reading of the message
  const read = await resolvePlan(ctx("Explain TCP, no visuals"), () => ({ visual: "animated" }));
  assert.equal(read.visual, "animated");
  assert.ok(read.trace.includes("host-planner"));
  // no planner, or one with no answer: the keyword reading decides
  assert.equal((await resolvePlan(ctx("Explain TCP, no visuals"))).visual, "none");
  assert.equal((await resolvePlan(ctx("Explain TCP, no visuals"), () => ({}))).visual, "none");
  const off = await resolvePlan(ctx("Explain TCP", { preferences: { animation: "off" } }), () => ({ features: { narrate: true, motion: "step-through" } }));
  assert.equal(off.features.narrate, false);
  assert.equal(off.motion, "none");
});

test("the prompt is gated: a feature the director did not enable is not described", () => {
  const plain = buildFlowPrompt({ allowScripts: true, followUps: true, plan: planByRules(ctx("hi")) });
  assert.ok(!plain.includes("NX.player") && !plain.includes("NARRATED") && !plain.includes("COMPONENTS"));
  assert.match(plain, /no visual/i);

  const concept = buildFlowPrompt({ allowScripts: true, followUps: true, plan: planByRules(ctx("Why is the sky blue?")) });
  assert.ok(!concept.includes("NX.story(") && !concept.includes("NX.line(") && !concept.includes("nx-sunrise"), "no story, charts or scenes for a plain concept");
  assert.ok(concept.includes("DESIGN SYSTEM") && concept.includes("SAFE BY CONSTRUCTION") && concept.includes("SPACE on a 4px grid") && concept.includes("LIVE, NOT A MOCKUP"));

  const algo = buildFlowPrompt({ allowScripts: true, plan: planByRules(ctx("Explain bubble sort")) });
  assert.match(algo, /NX\.player\(/);
  assert.match(algo, /NARRATED PLAYBACK[\s\S]*NX\.story/);
  assert.ok(!algo.includes("NX.line("), "no charts for an algorithm");

  const data = buildFlowPrompt({ allowScripts: true, plan: planByRules(ctx("show revenue growth over time")) });
  assert.match(data, /NX\.line\(/);
  assert.ok(!data.includes("NARRATED PLAYBACK"));

  const noMotion = buildFlowPrompt({ allowScripts: true, plan: planByRules(ctx("Explain bubble sort, no animations")) });
  assert.match(noMotion, /motion OFF/);
  assert.ok(!noMotion.includes("NX.player(") && !noMotion.includes("NX.story("));
  assert.ok(planByRules(ctx("Explain bubble sort")).features.narrate && algo.length < buildFlowPrompt({ allowScripts: true, followUps: true }).length, "gated prompts are shorter than the full one");
  assert.ok(!buildBuiltinCatalog(["story"]).includes("story {"));
});

test("end to end: plan event carries features and trace, and the gated system prompt is what the model sees", async () => {
  let system = "";
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "Explain how DNS works, no animations" }],
    ensureVisual: false, allowScripts: true, followUps: true,
    generateTextStream: async (a) => { system = a.system; return chunks("DNS maps names to addresses.", 8); },
  }));
  const plan = events.find((e) => e.type === "plan").plan;
  assert.equal(plan.features.motion, "none");
  assert.equal(plan.features.narrate, false);
  assert.ok(plan.trace.includes("veto-motion"));
  assert.match(system, /motion OFF/);
  assert.match(system, /NOT enabled, so do not use:[^\n]*narrated playback/);

  const events2 = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "Explain how DNS works" }], preferences: { animation: "off" },
    ensureVisual: false, allowScripts: true,
    generateTextStream: async () => chunks("ok", 8),
  }));
  assert.equal(events2.find((e) => e.type === "plan").plan.features.motion, "none", "host preference reaches the director");
});

test("layoutGuard: removes fixed/vh/vw and bounds wide boxes, leaves safe CSS alone, is idempotent", () => {
  const bad = '<div style="position:fixed;top:0;width:100vw;min-height:100vh;height:60dvh;color:red"></div><div style="width:900px"></div><div style="width:900px;max-width:600px"></div><div style="width:320px"></div><style>.a{position:sticky;height:100svh}</style>';
  const { html, fixes } = layoutGuard(bad);
  assert.ok(!/position\s*:\s*(fixed|sticky)/.test(html));
  assert.ok(!/\d(vh|dvh|svh)/.test(html) && !html.includes("100vw"));
  assert.match(html, /height:auto/);
  assert.match(html, /width:900px;max-width:100%/);
  assert.match(html, /width:900px;max-width:600px/, "an existing bound is respected");
  assert.match(html, /width:320px"/, "small widths untouched");
  assert.match(html, /color:red/);
  assert.deepEqual(fixes.sort(), ["position", "vh", "vw", "width"]);
  assert.equal(layoutGuard(html).html, html, "idempotent");
  const safe = '<div style="display:grid;gap:16px;max-width:100%">ok</div>';
  assert.equal(layoutGuard(safe).html, safe);
  assert.equal(layoutGuard("").html, "");
  // Games keep their full-viewport canvases.
  const game = '<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js"}}</script><canvas style="height:100vh"></canvas>';
  assert.match(buildSrcDoc(game, { sanitizeOptions: { allowScripts: true, allowModuleImports: true } }), /height:100vh/);
  assert.ok(!/height:100vh/.test(buildSrcDoc('<div style="height:100vh">x</div>', { sanitizeOptions: {} })));
});

test("guard + story runtime ship only where scripts are allowed", () => {
  const withJs = buildSrcDoc("<div>x</div>", { sanitizeOptions: { allowScripts: true } });
  assert.match(withJs, /data-nx-guard/);
  assert.ok(!withJs.includes("data-nx-runtime"), "the full runtime stays out unless used");
  assert.ok(!buildSrcDoc("<div>x</div>", { sanitizeOptions: { allowScripts: false } }).includes("data-nx-guard"));
  assert.match(buildSrcDoc("<div id=s></div><script>NX.story('#s',{steps:[{text:'a'}]})</script>", { sanitizeOptions: { allowScripts: true } }), /data-nx-runtime/);
});
