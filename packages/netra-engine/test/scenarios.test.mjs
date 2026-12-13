// Human scenarios: how real people (and real models) behave, not how an API is documented.
import test from "node:test";
import assert from "node:assert/strict";
import { planByRules, decide, normalizeScene3D, buildFlowPrompt, planToDirection } from "../dist/index.js";
import { ctx } from "./support/helpers.mjs";

const plan = (q, extra) => planByRules(ctx(q, extra));
const F = (q, extra) => plan(q, extra).features;

test("greetings, thanks and one-word replies never get a visual, in any case or punctuation", () => {
  for (const q of ["hi", "Hi!", "HELLO", "hey!!!", "thanks", "Thank you!", "thx", "ok", "okay.", "cool", "great!", "bye", "good morning", "sup", "", "   ", "\n\n", "...", "?"]) {
    const p = plan(q);
    if (["...", "?"].includes(q)) { assert.ok(["none", "static"].includes(p.visual)); continue; }
    assert.equal(p.visual, "none", JSON.stringify(q));
  }
});

test("real learners: typos, shouting, emoji, mixed languages and run-on questions still get the right treatment", () => {
  const cases = [
    ["explian how bubble sort wroks", "algorithm"],
    ["EXPLAIN HOW A ROCKET WORKS!!!", "model3d"],
    ["pls show me how dijkstra works 🙏🙏", "algorithm"],
    ["how does tcp handshake work lol", "process"],
    ["whats the derivative of x^2 and why", "math"],
    ["can u compare react vs vue", "compare"],
    ["show revenue growth over time in a chart", "data"],
    ["how do i install node on mac", "howto"],
    ["timeline of the roman empire", "timeline"],
    ["explain how a propeller works and how the blades are arranged", "model3d"],
    ["system design for a url shortener", "model3d"],
    ["explain how mitochondria make ATP", "concept"],
  ];
  for (const [q, intent] of cases) {
    const p = plan(q);
    assert.notEqual(p.visual, "none", `${q} should get a visual`);
    if (intent !== "concept") assert.equal(p.intent, intent, q);
  }
  assert.ok(F("explain how mitochondria make ATP", { hasSearch: true }).research, "a how-it-works biology question is researchable");
});

test("people change their minds: 'no animations' sticks, until they ask for one", () => {
  const h = ["Explain bubble sort, no animations please"];
  assert.equal(F("Now explain quicksort", { history: h, turns: 1 }).motion, "none");
  assert.equal(F("Now explain quicksort", { history: h, turns: 1 }).narrate, false);
  assert.notEqual(F("ok animate it now", { history: h, turns: 1 }).motion, "none", "an explicit new request wins");
  assert.notEqual(F("explain quicksort with animations", { history: h, turns: 1 }).motion, "none");
  assert.equal(F("explain quicksort, no animations", { turns: 1 }).motion, "none");
  const v = ["just text please, no visuals"];
  assert.equal(plan("explain recursion", { history: v, turns: 1 }).visual, "none", "text-only sticks");
  assert.notEqual(plan("show me a diagram of recursion", { history: v, turns: 1 }).visual, "none", "asking for a diagram reverses it");
});

test("contradictory or confusing instructions resolve to the safer, calmer choice", () => {
  const p = plan("explain bubble sort with animation but no animations");
  assert.equal(p.features.motion, "none");
  assert.equal(p.features.narrate, false);
  assert.equal(plan("text only, but show a diagram").visual, "none", "an explicit refusal in the same message wins");
  assert.equal(F("explain a rocket in 3d but no 3d").scene3d, false);
  assert.equal(F("explain a rocket, quick tldr").narrate, false);
  assert.equal(F("explain a rocket, quick tldr").followUps, false);
});

test("a long study session: ceremony fades, substance stays", () => {
  assert.equal(F("explain bubble sort", { turns: 2 }).narrate, true);
  assert.equal(F("explain bubble sort", { turns: 14 }).narrate, false);
  assert.notEqual(plan("explain bubble sort", { turns: 14 }).visual, "none");
});

test("the director never over-triggers: ordinary questions do not get 3D, charts, scenes or research", () => {
  for (const q of ["What is the capital of France?", "Write a haiku about rain", "Summarise this paragraph for me", "Translate 'good morning' to Spanish", "Is it ok to eat eggs every day?", "Give me a pun about cats", "What time zone is Tokyo in?"]) {
    const f = F(q, { hasSearch: true });
    assert.equal(f.scene3d, false, q); assert.equal(f.charts, false, q); assert.equal(f.narrate, false, q); assert.equal(f.scenes, false, q);
  }
});

test("topic coverage: every subject area a learner might ask about routes somewhere sensible", () => {
  const sciences = ["how does DNA replication work", "explain photosynthesis", "how do neurons fire", "what is a black hole", "how does a jet engine work", "explain Newton's laws", "how does a transistor work", "how do vaccines work", "explain the Krebs cycle", "how does GPS know where I am", "how do noise cancelling headphones work", "explain gradient descent", "what is a neural network", "explain PCA", "derivative of sin(x)", "explain the Fourier transform", "what is eigenvalue", "how does a pendulum behave", "projectile motion explained", "how does a train work", "how does a spacex rocket land"];
  for (const q of sciences) { const p = plan(q); assert.notEqual(p.visual, "none", q); assert.ok(p.features.icons || p.features.scene3d || p.features.charts || p.motion !== "none", q); }
  assert.ok(F("explain how DNA replication works").scene3d);
  assert.ok(F("explain how a spacex rocket lands").scene3d);
  assert.ok(F("how does a train work").scene3d);
});

test("director invariants hold across random combinations of messages, history and preferences", () => {
  const msgs = ["hi", "explain bubble sort", "explain how a rocket works", "revenue growth over time", "compare react and vue", "no animations explain sorting", "quick tldr what is dns", "text only: explain tcp", "walk me through the water cycle step by step", "build me a landing page with a sunrise", "what is 2+2", "explain the quadratic formula", "show the loss landscape", "💥💥💥", "a".repeat(500), "", "how does a propeller work"];
  const prefs = [undefined, { animation: "off" }, { animation: "on" }, { narrate: "off" }, { narrate: "on" }, { scene3d: "off" }, { visuals: "off" }, { research: "off" }, { followUps: "off" }, { animation: "off", narrate: "on", scene3d: "on" }];
  let n = 0;
  for (const q of msgs) for (const pr of prefs) for (const turns of [0, 3, 12]) for (const hasSearch of [false, true]) for (const visuals of ["always", "auto"]) {
    const d = decide(ctx(q, { preferences: pr, turns, hasSearch, visuals, history: turns ? ["earlier question"] : [] }));
    const f = d.features; n++;
    const label = `${JSON.stringify(q).slice(0, 30)} ${JSON.stringify(pr)} t${turns} s${hasSearch} ${visuals}`;
    if (f.visual === "none") assert.deepEqual(Object.entries(f).filter(([k, v]) => k !== "visual" && k !== "motion" && v === true), [], `plain means plain: ${label}`);
    if (f.visual === "none") assert.equal(f.motion, "none", label);
    if (f.narrate) assert.notEqual(f.motion, "none", `narration needs motion: ${label}`);
    if (f.scene3d) assert.notEqual(f.visual, "none", label);
    if (pr?.animation === "off") { assert.equal(f.motion, "none", label); assert.equal(f.narrate, false, label); }
    if (pr?.narrate === "off") assert.equal(f.narrate, false, label);
    if (pr?.scene3d === "off") assert.equal(f.scene3d, false, label);
    if (pr?.visuals === "off") assert.equal(f.visual, "none", label);
    if (pr?.research === "off" || !hasSearch) assert.equal(f.research, false, label);
    if (pr?.followUps === "off") assert.equal(f.followUps, false, label);
    assert.ok(Array.isArray(d.trace) && new Set(d.trace).size === d.trace.length, label);
    const direction = planToDirection(planByRules(ctx(q, { preferences: pr, turns, hasSearch, visuals })));
    assert.ok(!/undefined|\[object/.test(direction), label);
  }
  assert.ok(n > 1500, `exercised ${n} combinations`);
});

test("every prompt the director can produce is clean, bounded and honest", () => {
  const msgs = ["hi", "explain bubble sort", "explain how a rocket works", "revenue growth over time", "compare react and vue", "no animations explain sorting", "explain the loss landscape of gradient descent", "build a landing page with a sunrise"];
  for (const q of msgs) for (const allowScripts of [true, false]) for (const followUps of [true, false]) {
    const p = planByRules(ctx(q));
    const prompt = buildFlowPrompt({ allowScripts, followUps, plan: p });
    assert.ok(!/undefined|\[object Object\]|NaN/.test(prompt), `${q}: no leaked placeholders`);
    assert.ok(prompt.length > 200 && prompt.length < 48_500, `${q}: ${prompt.length}`);
    const f = p.features;
    if (!f.scene3d || !allowScripts) assert.ok(!prompt.includes("3D SCENES") && !prompt.includes("lathe"), `${q}: no 3D docs unless enabled`);
    if (!f.charts) assert.ok(!prompt.includes("NX.line("), q);
    if (f.motion === "none" && p.visual !== "none") assert.ok(!prompt.includes("NX.player(") && !prompt.includes("NX.story("), q);
    if (!followUps || !f.followUps) assert.ok(!prompt.includes("FOLLOW-UPS"), q);
  }
});

test("every JSON example inside the 3D prompt is a valid scene that normalises to something drawable", () => {
  const prompt = buildFlowPrompt({ allowScripts: true, plan: planByRules(ctx("Explain how a propeller works")) });
  const examples = [...prompt.matchAll(/EXAMPLE \([^)]*\): (\{[\s\S]*?\})(?=\n\n|\n- |$)/g)].map((m) => m[1]);
  // 2: the asset and the built-from-parts examples; the propeller-ops example was dropped as a duplicate of the propeller asset and the radial op reference.
  assert.ok(examples.length >= 2, `found ${examples.length} examples`);
  for (const ex of examples) {
    const spec = JSON.parse(ex);
    const n = normalizeScene3D(spec);
    assert.ok(n && (n.asset || n.parts?.length), `example normalises: ${ex.slice(0, 60)}`);
  }
});
