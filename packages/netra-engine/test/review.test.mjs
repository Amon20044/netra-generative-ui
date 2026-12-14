import test from "node:test";
import assert from "node:assert/strict";
import {
  REVIEW_RULES, runReviewRules, selfCheckPrompt, scriptProblem, reviewArtifacts, planByRules, createModelPlanner, parseDirection, resolvePlan,
  buildFlowPrompt, isArtifactStreamEvent,
} from "../dist/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";

const ctx = (query, extra = {}) => ({ query, turns: 0, hasData: false, hasTemplates: false, visuals: "always", ...extra });
async function* chunks(t, n = 13) { for (let i = 0; i < t.length; i += n) yield t.slice(i, i + n); }
const collect = async (r) => { const o = []; for await (const e of readArtifactStream(r)) o.push(e); return o; };
const target = (html, extra = {}) => ({ artifactId: "a1", title: "t", html, ...extra });
const run = (targets, over = {}) => runReviewRules({ query: "explain it", allowScripts: true, targets, ...over });
const rules = (f) => f.map((x) => x.rule);
const SANITIZE = { allowForms: true, allowScripts: true, allowInlineStyles: true, allowStyleTags: true, allowSvg: true, allowExternalFonts: false, allowVideoEmbeds: false, allowModuleImports: false };

test("rules: empty, prose-leak and placeholders are caught", () => {
  assert.deepEqual(rules(run([target("<div> </div>")])), ["empty"]);
  assert.ok(rules(run([target("<div>Hello</div><div>### Gameplay tips</div>")])).includes("prose-leak"));
  assert.ok(rules(run([target("<div>```js\nlet a</div>")])).includes("prose-leak"));
  assert.ok(!rules(run([target("<pre># a comment in code</pre><div>ok</div>")])).includes("prose-leak"));
  assert.ok(rules(run([target("<p>Lorem ipsum dolor</p>")])).includes("placeholder"));
  assert.ok(rules(run([target("<p>[insert your chart here]</p>")])).includes("placeholder"));
  assert.deepEqual(rules(run([target("<p>A real, complete sentence.</p>")])), []);
});

test("rules: scripts that would break in the sandbox are caught before the reader sees them", () => {
  assert.ok(rules(run([target("<button id=b>x</button><script>document.getElementById('b').onclick=()=>{ alert('hi') }</script>")])).includes("sandbox-api"));
  assert.ok(rules(run([target("<div id=o></div><script>fetch('https://api.example.com/x').then(r=>r.json())</script>")])).includes("sandbox-api"));
  assert.ok(rules(run([target("<div id=o></div><script>localStorage.setItem('a','1')</script>")])).includes("sandbox-api"));
  assert.ok(rules(run([target("<div id=o>x</div><script>var s = \"fetch( is just a string\"; o.textContent = s</script>")])).every((r) => r !== "sandbox-api"), "strings and comments never trigger");
  assert.ok(rules(run([target("<div id=o>x</div><script>document.getElementById('nope').textContent='a'</script>")])).includes("missing-element"));
  assert.ok(!rules(run([target("<div id=o>x</div><script>document.getElementById('o').textContent='a'</script>")])).includes("missing-element"));
  assert.ok(rules(run([target("<div id=o>x</div><script>function f( { return 1 </script>")])).includes("script-syntax"));
  assert.match(scriptProblem("let a = {") ?? "", /syntax|unbalanced/i);
  assert.equal(scriptProblem("const a = 1; for (let i=0;i<3;i++) a+i"), null);
  assert.ok(rules(run([target("<button>Go</button><p>text</p>")])).includes("dead-controls"));
  assert.ok(!rules(run([target("<button id=g>Go</button><script>g.addEventListener('click',()=>{})</script>")])).includes("dead-controls"));
  assert.ok(rules(run([target("<form><input></form><script>x=1</script>")])).includes("form-reload"));
  // scripts off: nothing about scripts is reported
  assert.deepEqual(rules(run([target("<div>ok</div><script>alert(1)</script>")], { allowScripts: false })), []);
});

test("rules: the director's contract is enforced on the whole answer (interaction, motion, medium)", () => {
  const plan = planByRules(ctx("explain quicksort"));
  assert.equal(plan.medium, "ui");
  const flat = run([target("<div class='card'>Quicksort picks a pivot.</div>")], { plan });
  assert.ok(rules(flat).includes("no-interaction") && rules(flat).includes("no-motion"));
  const good = run([target("<style>@keyframes a{from{opacity:0}}</style><button id=n>Next</button><script>n.addEventListener('click',()=>{})</script>")], { plan });
  assert.ok(!rules(good).includes("no-interaction") && !rules(good).includes("no-motion"), JSON.stringify(good));
  const quiz = run([target("<div>…</div>", { template: "quiz" })], { plan: planByRules(ctx("quiz me on the krebs cycle")) });
  assert.ok(!rules(quiz).includes("no-interaction"));
  const threeD = planByRules(ctx("show me a 3D robot"));
  assert.equal(threeD.medium, "3d");
  assert.ok(rules(run([target("<div>flat diagram of a robot</div>")], { plan: threeD, query: "show me a 3D robot" })).includes("wrong-medium"));
  assert.ok(rules(run([target("<div class=nx3d data-nx3d=1></div>", { template: "scene3d" })], { plan: planByRules(ctx("explain quicksort")), query: "explain quicksort" })).includes("wrong-medium"));
  assert.deepEqual(rules(run([target("<div>Hi</div>")], { plan: planByRules(ctx("hi")) })), [], "plain chat is never policed");
});

test("rules: the self-check in the prompt is the same list the reviewer enforces", () => {
  const sc = selfCheckPrompt();
  for (const r of REVIEW_RULES.filter((x) => x.severity !== "info")) assert.ok(sc.includes(r.guidance), r.id);
  const prompt = buildFlowPrompt({ plan: planByRules(ctx("explain quicksort")), allowScripts: true });
  assert.match(prompt, /SELF-CHECK/);
  assert.match(prompt, /sandbox has no network/);
  assert.ok(!/SELF-CHECK/.test(buildFlowPrompt({ plan: planByRules(ctx("hi")), allowScripts: true })), "no visual, no self-check");
});

test("review: deterministic fix streams a correction, a model repair is accepted only when better, empty visuals are deleted", async () => {
  const events = [];
  const emit = (e) => events.push(e);
  // 1. prose leak: deterministic
  let out = await reviewArtifacts({ emit, query: "make a game", allowScripts: true, sanitize: SANITIZE, targets: [target("<div>Game</div><div>### Gameplay & Visual Design</div>")], options: { llm: false } });
  const rep = events.find((e) => e.type === "artifact_replace");
  assert.ok(rep && !/###/.test(rep.html) && rep.revision === 1);
  assert.equal(out.fixed, 1);
  assert.equal(events.at(-1).type, "review");
  assert.ok(isArtifactStreamEvent(rep) && isArtifactStreamEvent(events.at(-1)));

  // 2. model repair accepted
  events.length = 0;
  const calls = [];
  out = await reviewArtifacts({
    emit, query: "a counter", allowScripts: true, sanitize: SANITIZE,
    targets: [target("<div id=o>0</div><script>document.getElementById('missing').textContent=1; alert(1)</script>")],
    generateText: async (o) => { calls.push(o); return "```html\n<div id=o>0</div><button id=b>+</button><script>b.addEventListener('click',()=>{o.textContent=+o.textContent+1})</script>\n```"; },
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].prompt, /missing-element|sandbox-api/);
  assert.match(calls[0].system, /QA engineer/);
  const r2 = events.find((e) => e.type === "artifact_replace");
  assert.ok(r2 && r2.html.includes("addEventListener") && !r2.html.includes("alert"));
  assert.equal(out.by, "model");
  assert.ok(events.some((e) => e.type === "stage" && e.id === "review" && e.status === "start"));
  assert.ok(events.some((e) => e.type === "stage" && e.id === "review" && e.status === "done"));

  // 3. a "repair" that is no better is rejected
  events.length = 0;
  out = await reviewArtifacts({ emit, query: "x", allowScripts: true, sanitize: SANITIZE, targets: [target("<div id=o>0</div><script>alert(1)</script>")], generateText: async () => "<div>0</div><script>fetch('/x');localStorage.a=1</script>" });
  assert.ok(!events.some((e) => e.type === "artifact_replace"), "worse output is never shown");
  assert.equal(out.fixed, 0);

  // 4. empty and unfixable -> deleted
  events.length = 0;
  out = await reviewArtifacts({ emit, query: "x", allowScripts: true, sanitize: SANITIZE, targets: [target("<div></div>")], generateText: async () => "REMOVE" });
  assert.deepEqual(events.filter((e) => e.type === "artifact_remove").map((e) => e.artifactId), ["a1"]);
  assert.equal(out.removed, 1);

  // 5. model failure or timeout: the visual stays, nothing throws
  events.length = 0;
  out = await reviewArtifacts({ emit, query: "x", allowScripts: true, sanitize: SANITIZE, targets: [target("<div id=o>0</div><script>alert(1)</script>")], generateText: async () => { throw new Error("boom"); } });
  assert.equal(out.fixed, 0);
  events.length = 0;
  await reviewArtifacts({ emit, query: "x", allowScripts: true, sanitize: SANITIZE, targets: [target("<div id=o>0</div><script>alert(1)</script>")], generateText: () => new Promise(() => {}), options: { timeoutMs: 30 } });
  assert.ok(!events.some((e) => e.type === "artifact_replace"));

  // 6. a clean answer costs nothing
  events.length = 0;
  out = await reviewArtifacts({ emit, query: "x", allowScripts: true, sanitize: SANITIZE, targets: [target("<p>fine</p>")], generateText: async () => { throw new Error("must not be called"); } });
  assert.deepEqual(events, []);
  assert.deepEqual(out.findings, []);
});

test("review: end to end, a broken model-written visual is corrected on the fly in the same stream", async () => {
  const broken = '<netra-ui title="Counter"><div id="o">0</div><button>Add</button><script>document.getElementById("count").textContent = 1; alert("hi")</script></netra-ui>';
  const text = `A counter holds a number and adds one each time you press the button, which is what this tiny demo shows.\n\n${broken}\n\nThat is all there is to it.`;
  let calls = 0;
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "make a counter button I can click" }],
    ensureVisual: false, allowScripts: true, smartIntent: false,
    generateTextStream: async () => chunks(text),
    generateText: async () => { calls++; return '<div id="o">0</div><button id="b">Add</button><script>b.addEventListener("click",()=>{o.textContent=+o.textContent+1})</script>'; },
  }));
  const types = events.map((e) => e.type);
  assert.ok(types.indexOf("artifact_done") < types.indexOf("artifact_replace"), "the original finishes first, the correction follows");
  assert.ok(types.indexOf("artifact_replace") < types.lastIndexOf("done"));
  assert.equal(calls, 1);
  const rev = events.find((e) => e.type === "review");
  assert.ok(rev && rev.fixed === 1 && rev.by === "model");
  const idStart = events.find((e) => e.type === "artifact_start").artifactId;
  assert.equal(events.find((e) => e.type === "artifact_replace").artifactId, idStart);
  // opt out
  calls = 0;
  const off = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "make a counter button I can click" }], ensureVisual: false, allowScripts: true, review: false, smartIntent: false,
    generateTextStream: async () => chunks(text), generateText: async () => { calls++; return ""; },
  }));
  assert.equal(calls, 0);
  assert.ok(!off.some((e) => e.type === "artifact_replace" || e.type === "review"));
});

test("smart intent: a model's classification fills in what the rules are unsure about, and never overrides a refusal", async () => {
  assert.deepEqual(parseDirection('sure {"medium":"3d","animate":true,"interactive":true,"narrate":false,"why":"a machine"}'), { medium: "3d", animate: true, interactive: true, narrate: false, why: "a machine" });
  assert.equal(parseDirection("nonsense"), undefined);
  assert.equal(parseDirection('{"medium":"hologram"}'), undefined);
  const planner = createModelPlanner(async () => '{"medium":"3d","animate":true,"interactive":true,"why":"an organ"}');
  const low = ctx("tell me about the Colosseum");
  assert.equal(planByRules(low).confidence, "low");
  const plan = await resolvePlan(low, planner);
  assert.equal(plan.medium, "3d");
  assert.equal(plan.features.scene3d, true);
  assert.equal(plan.features.interactive, true);
  assert.equal(plan.source, "model");
  // junk, errors and timeouts keep the rules
  for (const gen of [async () => "no json", async () => { throw new Error("x"); }, () => new Promise(() => {})]) {
    const p = await resolvePlan(low, createModelPlanner(gen, { timeoutMs: 30 }));
    assert.equal(p.source, "rules");
  }
  // the user said no visuals: the model reports the refusal and the veto holds, even over its own medium
  const refuse = await resolvePlan(ctx("tell me about the Colosseum, text only"), createModelPlanner(async () => '{"medium":"3d","declined":["visuals"]}'));
  assert.equal(refuse.visual, "none");
  const quiet = await resolvePlan(ctx("cuéntame sobre el Coliseo, sin animación"), createModelPlanner(async () => '{"medium":"ui","animate":true,"declined":["animation","not-a-refusal"]}'));
  assert.equal(quiet.motion, "none");
  assert.ok(quiet.trace.includes("declined:animation"), quiet.trace.join(" "));
  const never = await resolvePlan(low, createModelPlanner(async () => '{"medium":"3d"}'));
  assert.equal(never.medium, "3d");
  const noAnim = await resolvePlan(ctx("tell me about the Colosseum", { preferences: { animation: "off" } }), createModelPlanner(async () => '{"medium":"ui","animate":true}'));
  assert.equal(noAnim.features.motion, "none");
});

test("smart intent: only consulted when the rules are unsure; the direction states the medium, animation and interaction", async () => {
  let asked = 0;
  const gen = async (o) => { asked++; return '{"medium":"3d","animate":true,"interactive":true}'; };
  const run1 = async (q) => collect(createArtifactStreamResponse({ messages: [{ role: "user", content: q }], allowScripts: true, ensureVisual: false, generateText: gen, generateTextStream: async () => chunks("Short answer. ".repeat(3)) }));
  await run1("explain quicksort");
  assert.equal(asked, 0, "the rules were sure");
  const ev = await run1("tell me about the Colosseum");
  assert.equal(asked, 1);
  assert.equal(ev.find((e) => e.type === "plan").plan.medium, "3d");
  asked = 0;
  await collect(createArtifactStreamResponse({ messages: [{ role: "user", content: "tell me about the Colosseum" }], ensureVisual: false, smartIntent: false, generateText: gen, generateTextStream: async () => chunks("x") }));
  assert.equal(asked, 0);
  const direction = buildFlowPrompt({ plan: planByRules(ctx("how does a rocket engine work in 3D")), allowScripts: true });
  assert.match(direction, /DIRECTION|3D SCENES/);
});

test("an answer with only follow-up chips still gets its visual (chips are navigation, not content)", async () => {
  const calls = [];
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "make a todo app" }],
    smartIntent: false, review: false,
    generateTextStream: async (a) => {
      calls.push(a.system.includes("RECONCILIATION") ? "visual" : "answer");
      return a.system.includes("RECONCILIATION")
        ? chunks('<netra-ui title="Todo"><div id="o">todo</div></netra-ui>')
        : chunks('Here is a small todo app: type a task, press Enter, tick it off when it is done, and delete it when it is no longer needed, all in one tidy list you can use right away. '.repeat(2) + '\n\n<netra-ui title="Next" use="chips">["Add due dates","Sync across devices"]</netra-ui>');
    },
  }));
  assert.deepEqual(calls, ["answer", "visual"]);
  assert.equal(events.filter((e) => e.type === "artifact_done").length, 2);
});

// ------------------------------------------------------------------ the browser-side review loop + motion control
import { createReviewResponse } from "../dist/server/index.js";
import { buildSrcDoc } from "../dist/iframe/index.js";
import { CONTROL_RUNTIME } from "../dist/iframe/controlRuntime.js";
import { scoreIssues, setMotionSettings, getMotionSettings, MOTION_MIN, MOTION_MAX } from "../dist/client/index.js";

test("review endpoint: browser findings go to the model, the answer is sanitized, junk and oversize are refused", async () => {
  const seen = [];
  const gen = async (o) => { seen.push(o); return "```html\n<div id=o>0</div><button id=b>+</button><script>b.addEventListener('click',()=>{o.textContent=1})</script><img src=x onerror=alert(1)>\n```"; };
  const res = await createReviewResponse({ html: "<div>0</div><button>+</button>", issues: [{ rule: "dead-control", severity: "warn", message: "1 of 1 controls do nothing: +" }], query: "a counter", iteration: 2 }, { generateText: gen, sanitize: SANITIZE });
  const j = await res.json();
  assert.equal(res.status, 200); assert.equal(j.changed, true);
  assert.ok(!/onerror/.test(j.html) && /addEventListener/.test(j.html), "model output is sanitized");
  assert.match(seen[0].prompt, /round 2 of 3/); assert.match(seen[0].prompt, /Wire every control/); assert.match(seen[0].prompt, /real browser/);
  assert.equal((await createReviewResponse({ html: "" }, { generateText: gen, sanitize: SANITIZE })).status, 400);
  assert.equal((await createReviewResponse({ html: "x".repeat(70_000) }, { generateText: gen, sanitize: SANITIZE })).status, 413);
  const clean = await (await createReviewResponse({ html: "<p>fine</p>", issues: [] }, { generateText: async () => { throw new Error("not called"); }, sanitize: SANITIZE })).json();
  assert.equal(clean.changed, false);
  assert.equal((await createReviewResponse({ html: "<div id=o>0</div><script>alert(1)</script>" }, { generateText: () => new Promise(() => {}), sanitize: SANITIZE, timeoutMs: 20 })).status, 504);
  assert.equal((await (await createReviewResponse({ html: "<div></div>", issues: [{ rule: "blank", severity: "error", message: "x" }] }, { generateText: async () => "REMOVE", sanitize: SANITIZE })).json()).remove, true);
});

test("review loop scoring: errors outweigh warnings, info is free", () => {
  assert.equal(scoreIssues([]), 0);
  assert.equal(scoreIssues([{ rule: "a", severity: "error", message: "" }, { rule: "b", severity: "warn", message: "" }, { rule: "c", severity: "info", message: "" }]), 13);
});

test("motion control: every scripted frame carries the virtual clock and the probe; settings are clamped", () => {
  const doc = buildSrcDoc("<div>x</div><script>1</script>", { sanitizeOptions: SANITIZE });
  assert.ok(doc.indexOf("data-nx-control") !== -1 && doc.indexOf("data-nx-control") < doc.indexOf("<script>1"), "the control runtime runs before generated code");
  assert.ok(!buildSrcDoc("<div>x</div>", { sanitizeOptions: { ...SANITIZE, allowScripts: false } }).includes("data-nx-control"), "no scripts, no runtime");
  for (const needle of ["nxMotion", "nxProbe", "nxReport", "performance.now", "requestAnimationFrame", "updatePlaybackRate", "nx-reduce", "dead-control", "low-contrast", "horizontal-overflow", "runtime-error"]) assert.ok(CONTROL_RUNTIME.includes(needle), needle);
  assert.doesNotThrow(() => new Function(CONTROL_RUNTIME), "the runtime is valid JavaScript");
  assert.equal(setMotionSettings({ speed: 99 }).speed, MOTION_MAX);
  assert.equal(setMotionSettings({ speed: 0 }).speed, MOTION_MIN);
  assert.equal(setMotionSettings({ speed: 1, reduce: true }).reduce, true);
  assert.deepEqual(setMotionSettings({ reduce: false }), { speed: 1, reduce: false });
  assert.equal(getMotionSettings().speed, 1);
});

// ------------------------------------------------------------------ the browser-side loop, as logic (v1 -> v2 -> v3, keep the best)
import { runReviewLoop } from "../dist/client/index.js";
const iss = (n, sev = "warn") => Array.from({ length: n }, (_, i) => ({ rule: `r${i}`, severity: sev, message: `m${i}` }));

test("review loop: a clean v1 is left alone; no repair is requested", async () => {
  let repairs = 0;
  const r = await runReviewLoop("<p>ok</p>", { probe: async () => ({ issues: [], metrics: {} }), repair: async () => { repairs++; return null; } });
  assert.equal(r.state, "clean"); assert.equal(r.version, 1); assert.equal(repairs, 0); assert.deepEqual(r.versions, [{ version: 1, score: 0 }]);
});

test("review loop: v1 -> v2 -> v3, each version probed, the cleanest wins and is shown as it is found", async () => {
  const scores = { v1: 2, v2: 1, v3: 0 };
  const calls = [], shown = [], states = [];
  const r = await runReviewLoop("v1", {
    probe: async (h) => ({ issues: iss(scores[h], "error"), metrics: {} }),
    repair: async ({ html, issues, iteration }) => { calls.push({ html, n: issues.length, iteration }); return { html: `v${iteration + 1}`, reason: `round ${iteration}` }; },
    onBetter: (v) => shown.push(v.version), onState: (s) => states.push(`${s.state}${s.version}`),
  });
  assert.deepEqual(calls.map((c) => [c.html, c.n, c.iteration]), [["v1", 2, 1], ["v2", 1, 2]], "each round repairs the latest version with the latest findings");
  assert.deepEqual(shown, [2, 3]); assert.equal(r.state, "improved"); assert.equal(r.version, 3); assert.equal(r.html, "v3"); assert.deepEqual(r.versions.map((v) => v.score), [20, 10, 0]);
  assert.deepEqual(states, ["checking1", "fixing2", "fixing3"]);
});

test("review loop: a worse rewrite is discarded, never shown; the best version is kept", async () => {
  const score = { a: 2, b: 5, c: 3 }, shown = [];
  const r = await runReviewLoop("a", { probe: async (h) => ({ issues: iss(score[h]), metrics: {} }), repair: async ({ iteration }) => ({ html: iteration === 1 ? "b" : "c" }), onBetter: (v) => shown.push(v.html) });
  assert.equal(r.html, "a"); assert.equal(r.version, 1); assert.equal(r.state, "kept"); assert.deepEqual(shown, [], "nothing worse is ever shown");
  assert.deepEqual(r.versions.map((v) => v.score), [6, 15], "an unhelpful round ends the loop (no errors to chase)");
});

test("review loop: stops on offline repair, unchanged output, unprobeable rewrites and thrown errors; honours maxIterations", async () => {
  const probe = async (h) => ({ issues: iss(1), metrics: {}, thumbs: h === "a" ? ["data:image/png;base64,AA"] : undefined });
  let n = 0;
  assert.equal((await runReviewLoop("a", { probe, repair: async () => null })).state, "kept");
  assert.equal((await runReviewLoop("a", { probe, repair: async () => ({ html: "a" }) })).versions.length, 1, "an unchanged rewrite ends the loop");
  assert.equal((await runReviewLoop("a", { probe: async (h) => (h === "a" ? { issues: iss(1), metrics: {} } : null), repair: async () => ({ html: "b" }) })).html, "a", "a rewrite that cannot be checked is not shown");
  assert.equal((await runReviewLoop("a", { probe, repair: async () => { throw new Error("boom"); } })).state, "kept");
  assert.equal((await runReviewLoop("a", { probe: async () => { throw new Error("no browser"); }, repair: async () => null })).state, "unchecked");
  await runReviewLoop("a", { probe: async () => ({ issues: iss(1), metrics: {} }), repair: async ({ html }) => { n++; return { html: html + "x" }; } }, { maxIterations: 1 });
  assert.equal(n, 1);
  // warnings: a repair that does not help ends the loop
  n = 0; await runReviewLoop("a", { probe: async () => ({ issues: iss(2), metrics: {} }), repair: async ({ html }) => { n++; return { html: html + "x" }; } });
  assert.equal(n, 1, "an unhelpful round ends the loop");
  // improving every round: up to the configured rounds (default 3), never more than eight
  let k = 0; n = 0; await runReviewLoop("a", { probe: async () => ({ issues: iss(Math.max(1, 20 - k++)), metrics: {} }), repair: async ({ html }) => { n++; return { html: html + "x" }; } });
  assert.equal(n, 3, "three repair rounds by default");
  k = 0; n = 0; await runReviewLoop("a", { probe: async () => ({ issues: iss(Math.max(1, 30 - k++)), metrics: {} }), repair: async ({ html }) => { n++; return { html: html + "x" }; } }, { maxIterations: 20 });
  assert.equal(n, 8, "never more than eight rounds for warnings, whatever is asked");
  // errors: kept repairing past the limit, up to the hard cap
  n = 0; await runReviewLoop("a", { probe: async () => ({ issues: [{ rule: "runtime-error", severity: "error", message: "boom" }], metrics: {} }), repair: async ({ html }) => { n++; return { html: html + "x" }; } }, { maxIterations: 2 });
  assert.equal(n, 12, "an error keeps the repairs coming up to MAX_REPAIR_ROUNDS");
  assert.deepEqual((await runReviewLoop("a", { probe, repair: async () => null })).thumbs, ["data:image/png;base64,AA"], "3D screenshots are carried through");
});

test("both repair paths preserve the visual on JSON, partial edits, or a model-requested deletion", async () => {
  const html = '<div id="count">0</div><button id="inc">Add</button><script>document.getElementById("missing").onclick = () => {}</script>';
  const edit = { find: 'getElementById("missing")', replace: 'getElementById("inc")' };
  const patch = JSON.stringify({ edits: [edit] });
  for (const [reply, accepted] of [
    [JSON.stringify({ summary: "I have fixed the missing button" }), false],
    ["I fixed the missing element lookup.", false],
    ["REMOVE", false],
    [JSON.stringify([edit, { find: "no such text", replace: "" }]), false],
    [patch, true],
  ]) {
    const events = [];
    await reviewArtifacts({ emit: (e) => events.push(e), query: "counter", targets: [target(html)], allowScripts: true, sanitize: SANITIZE, generateText: () => reply });
    const replacements = events.filter((e) => e.type === "artifact_replace");
    assert.equal(replacements.length, Number(accepted), reply);
    assert.ok(!events.some((e) => e.type === "artifact_remove"));
    const result = await (await createReviewResponse({ html }, { generateText: () => reply, sanitize: SANITIZE })).json();
    assert.equal(result.changed, accepted);
    assert.equal(result.html, accepted ? replacements[0].html : html);
  }
});
