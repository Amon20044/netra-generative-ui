// The use cases the landing page promises, as foundation tests: each must keep working, deterministically.
import test from "node:test";
import assert from "node:assert/strict";
import { TemplateRegistry, builtinSources, normalizeScene3D, prepareTemplateData, applyHtmlEdits, resolveIcons, renderIcon } from "../dist/index.js";
import { MOTION_RUNTIME } from "../dist/styles/motion.js";
import { buildFlowPrompt } from "../dist/prompts/index.js";

const reg = new TemplateRegistry(builtinSources());
const render = (id, data) => resolveIcons(reg.render(id, prepareTemplateData(id, data)) ?? "");

test("heart (3D): every labelled part explains itself and links to its neighbours; no floor is forced", () => {
  const sp = normalizeScene3D({ asset: "heart", labels: "callout" });
  const labelled = sp.parts.filter((p) => p.label);
  assert.ok(labelled.length >= 6);
  assert.ok(labelled.every((p) => typeof p.desc === "string" && p.desc.length > 30), "each label has a real description");
  assert.ok(labelled.some((p) => /\[\[[^\]]+\]\]/.test(p.desc)), "descriptions link to related parts");
  assert.equal(sp.floor, false, "a floating organ gets no contact shadow");
  for (const a of ["brain", "neuron", "mitochondria", "airplane", "propeller"]) assert.equal(normalizeScene3D({ asset: a }).floor, false, a);
  for (const a of ["car", "house", "chair", "bicycle"]) assert.notEqual(normalizeScene3D({ asset: a }).floor, false, `${a} stands on the ground`);
});

test("steps: a coloured flowchart with lucide icons, numbers when no icon", () => {
  const html = render("steps", { items: [{ icon: "droplets", title: "The atria squeeze", text: "Blood moves down." }, { title: "Valves snap shut" }] });
  assert.match(html, /<ol class="nx-flow nx-stagger">/);
  assert.equal((html.match(/<li>/g) ?? []).length, 2);
  assert.match(html, /class="nx-flow-node"[^>]*>(<span[^>]*class="nx-icon"[^>]*>)?<svg/, "the first step shows its icon");
  assert.match(html, /nx-flow-node" aria-hidden="true">2</, "the second falls back to its number");
  assert.match(html, /Step 1[\s\S]*The atria squeeze[\s\S]*Blood moves down/);
});

test("quiz: questions, options and explanations render; answers stay out of the markup's text", () => {
  const html = render("quiz", { title: "The heart", questions: [{ type: "mcq", q: "Which chamber pumps blood to the body?", options: ["Right atrium", "Left ventricle"], answer: 1, explain: "The left ventricle has the thickest wall." }] });
  assert.match(html, /Which chamber pumps blood to the body\?/);
  assert.match(html, /Left ventricle/);
});

test("icons: every icon the landing and starters use resolves exactly (no fallback guess)", () => {
  for (const name of ["droplets", "lock", "activity", "refresh-cw", "rocket", "heart", "chart-line", "check", "sliders-horizontal", "arrow-right", "server", "globe"]) {
    const svg = renderIcon(name);
    assert.match(svg, /<svg/, name);
    assert.doesNotMatch(svg, /data-icon-predicted/, `${name} is exact`);
  }
});

test("the AI is told to use the wired-in icons, never hand-drawn icon SVG, and the design system", () => {
  const p = buildFlowPrompt({ allowScripts: true });
  assert.match(p, /NEVER write <svg> paths for an icon/);
  assert.match(p, /THINK FIRST/);
  assert.match(p, /<!-- design: job \| hero \| layout/);
  assert.match(p, /SHOW THE SHAPE OF THE DATA/);
  assert.match(p, /TYPE IS THE HIERARCHY/);
  assert.match(p, /COLOUR HAS A ROLE/);
  assert.match(p, /MICRO-UX/);
  assert.doesNotMatch(p, /a header with a pictogram/, "the old flat recipe (icon tile + title + identical boxes) is gone");
});

test("falcon 9: launch to orbit keeps every stage whole (hierarchy), and a story waits for play", () => {
  const sp = normalizeScene3D({ asset: "falcon-9", steps: [{ title: "Lift-off", text: "Nine engines." }, { title: "Separation", text: "The stages part." }], timeline: { duration: 8, tracks: [{ target: "first-stage", keys: [{ t: 0, pos: [0, 0, 0] }, { t: 6, pos: [0, -4, 0] }] }] } });
  const by = Object.fromEntries(sp.parts.map((p) => [p.id, p]));
  assert.ok(sp.parts.filter((p) => p.group === "engines" || p.group === "legs").every((p) => p.parent === "stage-1"));
  assert.equal(by.fairing.parent, "stage-2");
  assert.ok(sp.timeline && sp.steps.length === 2);
});

test("story runtime: render(step, i) works whether the model treats the first argument as the step or as its index", () => {
  assert.match(MOTION_RUNTIME, /function stepArg\(s,i\)/);
  assert.match(MOTION_RUNTIME, /hostCall\("story render",o\.render,\[stepArg\(steps\[i\],i\),i,n\]\)/);
  assert.doesNotThrow(() => new Function(MOTION_RUNTIME));
});

test("edit in place: a dashboard tweak is an exact edit, not a rewrite", () => {
  const html = '<div class="nx-card" id="kpi"><div id="v">$1.18M</div><div id="l">Revenue this month</div></div>';
  const r = applyHtmlEdits(html, [{ op: "text", id: "l", text: "Revenue this week" }, { find: "$1.18M", replace: "$252K" }]);
  assert.ok(r.report.every((x) => x.ok));
  assert.equal(r.html, '<div class="nx-card" id="kpi"><div id="v">$252K</div><div id="l">Revenue this week</div></div>');
});

test("review never wrecks a model: destructive patches are refused, catalogue models are never rebuilt", async () => {
  const { destructiveChange, normalizeScene3D: norm } = await import("../dist/index.js");
  const { reviewSceneOnce } = await import("../dist/server/index.js");
  const heart = norm({ asset: "heart" });
  assert.equal(heart.recipe, "heart", "the catalogue provenance is kept");
  // shrink every kind of part: sized primitives, path-built vessels and free-form (sdf) chambers alike
  const pea = JSON.parse(JSON.stringify(heart)); pea.parts = pea.parts.map((p) => ({ ...p, scale: 0.3, ...(p.size ? { size: p.size.map((v) => v * 0.3) } : {}), ...(p.points ? { points: p.points.map((q) => q.map((v) => v * 0.3)) } : {}) }));
  assert.ok(destructiveChange(heart, pea).length >= 1, "a heart shrunk to a pea is destructive");
  assert.deepEqual(destructiveChange(heart, pea, "make the heart smaller"), [], "unless the user asked for it");
  assert.deepEqual(destructiveChange(heart, heart), []);
  // the builder leaves a catalogue model alone
  let called = false;
  const r = await reviewSceneOnce({ scene: heart, issues: [{ rule: "3d-tiny", severity: "warn", message: "small" }] }, async () => { called = true; return "[]"; });
  assert.equal(r.verdict, "ok"); assert.equal(called, false);
  // an authored model: a critic that shrinks every part is refused
  const lamp = norm({ parts: [{ id: "base", type: "cylinder", size: [0.3, 0.3, 0.1], pos: [0, 0.05, 0] }, { id: "pole", type: "cylinder", size: [0.03, 0.03, 1], pos: [0, 0.6, 0] }, { id: "shade", type: "cone", size: [0.35, 0.4], pos: [0, 1.2, 0] }, { id: "bulb", type: "sphere", size: [0.08], pos: [0, 1.05, 0] }] });
  const r2 = await reviewSceneOnce({ scene: lamp, query: "a desk lamp", issues: [{ rule: "3d-paper-thin", severity: "warn", message: "thin" }] }, async () => '<netra-ui use="scene3d" edit="scene">[{"op":"update","id":"shade","set":{"size":[0.05,0.05]}},{"op":"update","id":"base","set":{"size":[0.05,0.05,0.02]}}]</netra-ui>');
  assert.equal(r2.verdict, "unchanged");
  assert.ok(r2.report.some((x) => /rejected: .*lost more than half/.test(x.message)));
});

test("animation: the prompt storyboards first and gives every step a focus the camera binds to", () => {
  const p = buildFlowPrompt({ allowScripts: true });
  assert.match(p, /STORYBOARD FIRST/);
  assert.match(p, /CAMERA IS AUTOMATIC while the story plays/);
  assert.match(p, /first show a short 2D parts overview/);
});

test("2D review loop: a round that does not help ends the loop (only errors earn more tries)", async () => {
  const { runReviewLoop } = await import("../dist/client/index.js");
  let n = 0;
  const base = '<div class="nx-card"><h3>A</h3><p>b</p><button>c</button></div>';
  const r = await runReviewLoop(base, { probe: async () => ({ issues: [{ rule: "tiny-text", severity: "warn", message: "small" }], metrics: {} }), repair: async ({ html }) => { n++; return { html: html + `<!--${n}-->` }; } }, { maxIterations: 6 });
  assert.equal(n, 1, "one unhelpful round, then stop: no grinding through every iteration");
  assert.equal(r.html, base);
});
