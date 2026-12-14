import test from "node:test";
import assert from "node:assert/strict";
import { normalizeScene3D, normalizeScene3DReport, measureScene, describeScene, inspectScene, SCENE_TOOL_SCHEMAS, qFromTo, parseRef, parseAxis, buildFlowPrompt, planByRules } from "../dist/index.js";

const close = (a, b, tol, msg) => { for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[i] - b[i]) <= tol, `${msg}: [${a}] vs [${b}]`); };
const one = (part, extra = {}) => normalizeScene3D({ parts: [part], ...extra });
const m = (spec, id) => measureScene(spec, [id])[0];
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 4 - 2;

test("span: for every elongated primitive and any two points, the part runs exactly from A to B", () => {
  for (const type of ["cylinder", "capsule", "cone", "box"]) {
    for (let k = 0; k < 40; k++) {
      const A = [rnd(), rnd(), rnd()], B = [rnd(), rnd(), rnd()];
      const s = one({ id: "bar", type, size: [0.05, 0.05, 0.05], span: [A, B] });
      const r = m(s, "bar");
      close(r.start, A, 2e-3, `${type} start`); close(r.end, B, 2e-3, `${type} end`);
      assert.ok(Math.abs(r.length - Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2])) < 2e-3, `${type} length`);
    }
  }
  // straight down (the 180-degree case) and a zero-length span never produce NaN
  const down = m(one({ id: "leg", type: "cylinder", size: [0.03, 0.03], span: [[0, 1, 0], [0, 0, 0]] }), "leg");
  close(down.start, [0, 1, 0], 1e-4, "down start"); close(down.end, [0, 0, 0], 1e-4, "down end");
  const zero = one({ id: "dot", type: "cylinder", size: [0.03, 0.03], span: [[1, 1, 1], [1, 1, 1]] });
  assert.ok(zero.parts[0].pos.every(Number.isFinite) && (zero.parts[0].quat ?? [0, 0, 0, 1]).every(Number.isFinite));
});

test("axis: each primitive's main axis points where it is told; roll twists about it; torus axis is its axle", () => {
  for (const [type, size] of [["cylinder", [0.1, 0.1, 1]], ["capsule", [0.1, 1]], ["cone", [0.2, 1]], ["box", [0.2, 1, 0.3]], ["torus", [0.5, 0.05]], ["ring", [0.2, 0.5]]]) {
    for (const [ax, v] of [["x", [1, 0, 0]], ["-x", [-1, 0, 0]], ["y", [0, 1, 0]], ["z", [0, 0, 1]], [[1, 1, 0], [Math.SQRT1_2, Math.SQRT1_2, 0]]]) {
      const r = m(one({ id: "p", type, size, axis: ax }), "p");
      close(r.axis, v, 1e-4, `${type} axis ${JSON.stringify(ax)}`);
    }
  }
  const wheel = m(one({ id: "w", type: "torus", size: [0.34, 0.03], axis: "z" }), "w");
  close(wheel.axis, [0, 0, 1], 1e-6, "a wheel's axle"); assert.ok(wheel.bounds[1][1] - wheel.bounds[0][1] > 0.7 && wheel.bounds[1][2] - wheel.bounds[0][2] < 0.07, "and it stands upright (tall in y, thin in z)");
  const flat = m(one({ id: "w", type: "torus", size: [0.34, 0.03], axis: "y" }), "w");
  assert.ok(flat.bounds[1][1] - flat.bounds[0][1] < 0.07, "axis y lays it flat, as asked");
  const rolled = m(one({ id: "b", type: "box", size: [1, 0.1, 0.2], axis: "y", roll: 90 }), "b");
  close(rolled.axis, [0, 1, 0], 1e-4, "roll keeps the axis"); assert.ok(rolled.anchors.right[2] !== 0 && Math.abs(rolled.anchors.right[0]) < 1e-3, "and turns the box about it");
  assert.equal(parseAxis("q"), null); assert.deepEqual(parseAxis("-z"), [0, 0, -1]);
  assert.deepEqual(qFromTo([0, 1, 0], [0, -1, 0]).map((v) => Math.abs(Math.round(v * 1e6) / 1e6)).slice(3), [0]);
});

test("anchors: attach to ends and faces, with world offsets, through rotated parents, in any authoring order", () => {
  const s = normalizeScene3D({ parts: [
    { id: "post", type: "cylinder", size: [0.05, 0.05], span: [[0, 0, 0], [0, 1, 0]] },
    { id: "lamp", type: "sphere", size: [0.1], pos: "@arm.end" },               // refers to a part written AFTER it: resolved on a later pass
    { id: "arm", type: "box", size: [0.04, 0.04], span: ["@post.end", { at: "post.end", offset: [0.6, 0, 0] }] },
    { id: "cap", type: "cone", size: [0.08, 0.1], pos: { at: "post.top", offset: [0, 0.05, 0] } },
    { id: "hub", type: "cylinder", size: [0.1, 0.1, 0.1], pos: [2, 0.5, 0], axis: "z" },
    { id: "bolt", parent: "hub", type: "sphere", size: [0.02], pos: { at: "hub.center", offset: [0, 0, 0.2] } },
    { id: "ghost", type: "sphere", size: [0.1], pos: "@nope.end" },
  ] });
  const at = (id) => s.parts.find((p) => p.id === id).pos;
  close(at("lamp"), [0.6, 1, 0], 1e-3, "lamp at the arm's end");
  close(m(s, "arm").start, [0, 1, 0], 1e-3, "arm starts at the post top");
  close(at("cap"), [0, 1.05, 0], 1e-3, "cap above the post");
  close(at("bolt"), [2, 0.5, 0.2], 1e-3, "a child of a rotated parent lands at the WORLD offset");
  assert.equal(s.parts.find((p) => p.id === "ghost"), undefined, "an unknown anchor is never drawn at a guessed place");
  assert.deepEqual(parseRef("@arm.end"), { id: "arm", anchor: "end", offset: [0, 0, 0] }); assert.equal(parseRef("arm.sideways"), null); assert.equal(parseRef("<script>"), null);
  const cyc = normalizeScene3DReport({ parts: [{ id: "a", type: "sphere", pos: "@b.end" }, { id: "b", type: "sphere", pos: "@a.end" }, { id: "c", type: "box" }] });
  assert.deepEqual(cyc.spec.parts.map((p) => p.id), ["c"], "a cycle terminates, and neither part is placed by a guess");
  assert.deepEqual(cyc.repairs.filter((r) => r.kind === "lost").map((r) => r.id).sort(), ["a", "b"], "both are reported");
  const ghost = normalizeScene3DReport({ parts: [{ id: "c", type: "box" }, { id: "ghost", type: "sphere", pos: "@nope.end" }] });
  assert.match(ghost.repairs[0].message, /ghost: "@nope.end" is not a known anchor/);
  assert.equal(JSON.stringify(normalizeScene3D(s)), JSON.stringify(s), "idempotent (rebuilt from the authoring graph)");
  assert.ok(s.graph.parts.some((p) => p.span), "the graph keeps the authoring form, so an edit re-resolves everything");
});

test("motion: spin about its own axle or a world axis, hinges swing, children inherit their parent's motion with its pivot", () => {
  const s = normalizeScene3D({ parts: [
    { id: "wheel", type: "torus", size: [0.3, 0.03], pos: [1, 0.3, 0], axis: "z", anim: { type: "spin", axis: "self", speed: -3 } },
    { id: "spoke", parent: "wheel", type: "cylinder", size: [0.005, 0.005], span: ["@wheel.center", { at: "wheel.center", offset: [0, 0.28, 0] }] },
    { id: "tip", parent: "spoke", type: "sphere", size: [0.02], pos: "@spoke.end" },
    { id: "door", type: "box", size: [0.9, 2, 0.05], pos: [3, 1, 0], anim: { type: "swing", axis: "y", amp: 60, pivot: "@door.left" } },
    { id: "fan", type: "box", size: [1, 0.02, 0.1], pos: [0, 2, 0], anim: { type: "spin", axis: [0, 1, 0] } },
  ] });
  const by = Object.fromEntries(s.parts.map((p) => [p.id, p]));
  assert.deepEqual(by.wheel.anim.axisVec, [0, 0, 1]);
  assert.deepEqual(by.spoke.anim.axisVec, [0, 0, 1]); assert.equal(by.spoke.anim.inherited, true); close(by.spoke.anim.pivot, [1, 0.3, 0], 1e-4, "spokes turn about the axle");
  assert.equal(by.tip.anim.inherited, true, "grandchildren too"); close(by.tip.anim.pivot, [1, 0.3, 0], 1e-4, "tip");
  assert.equal(by.door.anim.type, "swing"); close(by.door.anim.pivot, [2.55, 1, 0], 1e-4, "the hinge is the door's left edge"); assert.equal(by.door.anim.amp, 60);
  assert.deepEqual(by.fan.anim.axisVec, [0, 1, 0]);
});

test("bicycle: built only from rules, every tube meets its joints, spokes are true, nothing floats", () => {
  const s = normalizeScene3D({ asset: "bicycle" });
  assert.ok(s.parts.length >= 40);
  const J = { RA: [-0.52, 0.36, 0], FA: [0.52, 0.36, 0], BB: [-0.04, 0.3, 0], ST: [-0.17, 0.86, 0], HT: [0.37, 0.84, 0], HB: [0.41, 0.67, 0] };
  for (const [id, a, b] of [["seat-tube", "BB", "ST"], ["top-tube", "ST", "HT"], ["down-tube", "BB", "HB"], ["head-tube", "HB", "HT"], ["chainstay", "BB", "RA"], ["seatstay", "ST", "RA"], ["fork", "HB", "FA"]]) {
    const r = m(s, id); close(r.start, J[a], 1e-3, `${id} start`); close(r.end, J[b], 1e-3, `${id} end`);
  }
  for (const side of ["rear", "front"]) {
    const spokes = measureScene(s).filter((x) => x.id.startsWith(`${side}-spoke`));
    assert.equal(spokes.length, 12, `${side}: 12 spokes`);
    const axle = side === "rear" ? J.RA : J.FA;
    for (const sp of spokes) { close(sp.start, axle, 1e-3, `${sp.id} starts at the axle`); assert.ok(Math.abs(Math.hypot(sp.end[0] - axle[0], sp.end[1] - axle[1]) - 0.3) < 1e-3 && Math.abs(sp.end[2]) < 1e-6, `${sp.id} reaches the rim in the wheel plane`); }
    assert.deepEqual(m(s, `${side}-wheel`).axis, [0, 0, 1], "wheels stand upright with the axle along z");
  }
  assert.ok(!inspectScene(s).issues.some((i) => i.rule === "disconnected"), JSON.stringify(inspectScene(s).issues));
  assert.equal(JSON.stringify(normalizeScene3D(s)), JSON.stringify(s));
});

test("agent tools: the outline reports lengths, axes and ends; a measure tool exists; the prompt teaches the rules", () => {
  const text = describeScene(normalizeScene3D({ asset: "bicycle" }));
  assert.match(text, /seat-tube .*len 0\.57 axis \[-0\.23,0\.97,0\] → start \[-0\.04,0\.3,0\] end \[-0\.17,0\.86,0\]/);
  assert.ok(SCENE_TOOL_SCHEMAS.scene_measure);
  const p = buildFlowPrompt({ plan: planByRules({ query: "build a 3D bicycle", turns: 0, hasData: false, hasTemplates: false, visuals: "always" }), allowScripts: true });
  for (const rule of [/ATTACH BY ANCHORS/, /JOINTS AT THE REAL PIVOT/, /"span"/, /"axis":"self"/, /@body\.end/, /swing/, /PLAN THE GRAPH/, /CLEAN STAGE/]) assert.match(p, rule);
});

import { applyScenePatch, extractScenes, sceneEditingContext, inspectScene as inspect2 } from "../dist/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";
async function* chunks(t, n = 11) { for (let i = 0; i < t.length; i += n) yield t.slice(i, i + n); }
const collect = async (r) => { const o = []; for await (const e of readArtifactStream(r)) o.push(e); return o; };

test("reuse: a whole catalogue model drops into an existing scene with prefixed ids, rewritten references and correct joints", () => {
  const r = applyScenePatch(normalizeScene3D({ asset: "bicycle" }), [{ op: "add", asset: "person", pos: [1.5, 0, 0], as: "rider", params: { walk: true } }, { op: "add", asset: "person", pos: [-1.5, 0, 0] }, { op: "add", asset: "pendulum" }]);
  assert.deepEqual(r.report.map((x) => x.ok), [true, true, false], "engine-built assets cannot be added as parts, and say so");
  assert.match(r.report[2].message, /cannot be added as parts/);
  const by = Object.fromEntries(r.spec.parts.map((p) => [p.id, p]));
  assert.ok(by["rider-torso"] && by["person-torso"] && by["rear-wheel"], "both people and the bike");
  assert.equal(by["rider-hand-l"].parent, "rider-arm-l", "parents are rewritten");
  for (const who of ["rider", "person"]) {
    const leg = m(r.spec, `${who}-leg-l`), foot = m(r.spec, `${who}-foot-l`);
    assert.ok(Math.abs(foot.center[0] - leg.end[0]) < 0.02 && Math.abs(foot.center[1] - 0.05) < 0.01, `${who}: the foot is at the end of the leg, on the ground`);
  }
  close(m(r.spec, "rider-leg-l").start, [1.4, 0.92, 0], 1e-3, "moved to `pos`");
  assert.equal(by["rider-leg-l"].anim.type, "swing"); close(by["rider-leg-l"].anim.pivot, [1.4, 0.92, 0], 1e-3, "the hip hinge moved with it");
  assert.deepEqual(inspect2(r.spec).issues, [], "people standing beside the bike are separate objects, not defects");
  const ng = { ...r.spec }; delete ng.graph;
  assert.equal(JSON.stringify(normalizeScene3D(ng).parts), JSON.stringify(r.spec.parts), "a resolved scene is never composed twice");
});

test("every part-built asset re-normalises to itself, with or without its authoring graph", () => {
  for (const id of ["bicycle", "person", "car", "robot", "airplane", "house", "tree", "chair", "heart", "brain", "propeller", "train", "falcon-9", "mitochondria", "neuron"]) {
    const s = normalizeScene3D({ asset: id });
    assert.equal(JSON.stringify(normalizeScene3D(s)), JSON.stringify(s), `${id} with graph`);
    const ng = { ...s }; delete ng.graph;
    assert.equal(JSON.stringify(normalizeScene3D(ng).parts), JSON.stringify(s.parts), `${id} without graph`);
  }
});

test("scenes travel by id: the model reads a compact outline, the server applies patches to the real scene", async () => {
  const scene = normalizeScene3D({ asset: "bicycle" });
  const json = JSON.stringify(scene);
  const messages = [{ role: "assistant", content: 'Here is the bike.\n\n[3D scene id=art-7 title="Bike"]\n\n' }, { role: "user", content: "add a person next to the bike" }];
  assert.deepEqual(extractScenes(messages, { "art-7": scene }).map((s) => s.id), ["art-7"]);
  assert.deepEqual(extractScenes(messages, {}), [], "no data, no scene");
  const ctx = sceneEditingContext(extractScenes(messages, { "art-7": scene }));
  assert.ok(ctx.length < json.length / 2, `the outline (${ctx.length}) is far smaller than the JSON (${json.length})`);
  assert.match(ctx, /"asset":"person"/);
  let system = "", seenContent = "";
  const events = await collect(createArtifactStreamResponse({
    messages, scenes: { "art-7": scene }, allowScripts: true, smartIntent: false, review: false,
    generateTextStream: async (a) => { system = a.system; seenContent = JSON.stringify(a.messages); return chunks('Added.\n\n<netra-ui use="scene3d" edit="art-7">[{"op":"add","asset":"person","pos":[1.4,0,0.5],"as":"rider"}]</netra-ui>'); },
  }));
  assert.match(system, /scene id=art-7/); assert.ok(!seenContent.includes('"parts"'), "the model never receives the scene JSON");
  const rep = events.find((e) => e.type === "artifact_replace");
  assert.equal(rep.artifactId, "art-7"); assert.ok(rep.data.parts.some((p) => p.id === "rider-head") && rep.data.parts.some((p) => p.id === "rear-wheel"));
  assert.ok(events.some((e) => e.type === "scene_build" && e.ops.some((o) => o.op === "add" && o.part.id === "rider-torso")), "the person assembles live into the scene");
});

test("timeline and environment: bounded, sorted, eased, idempotent; junk is dropped", () => {
  const s = normalizeScene3D({ parts: [{ id: "body", group: "rocket", type: "cylinder", size: [0.3, 0.3, 2], pos: [0, 1, 0] }],
    environment: { sky: "#8ec5ff", ground: true, stars: true, clouds: true, evil: "<x>" },
    steps: [{ text: "Ignition", at: 0 }, { text: "Lift-off", at: 2 }],
    timeline: { duration: 12, tracks: [
      { target: "rocket", keys: [{ t: 10, pos: [0, 60, 0], ease: "in" }, { t: 0, pos: [0, 0, 0] }, { t: 5, rot: [0, 0, -10], ease: "wobble" }, { t: 3, nothing: 1 }] },
      { target: "camera", follow: "rocket", offset: [7, 2, 10] }, { target: "sky", keys: [{ t: 9, color: "#050611" }] }, { target: "<script>", keys: [{ t: 1, pos: [0, 1, 0] }] }, { target: "x" }, "junk"] } });
  const tl = s.timeline;
  assert.equal(tl.duration, 12); assert.equal(tl.tracks.length, 4);
  assert.deepEqual(tl.tracks[0].keys.map((k) => k.t), [0, 5, 10], "sorted, empty keys dropped");
  assert.equal(tl.tracks[0].keys[1].ease, undefined, "unknown easing dropped"); assert.equal(tl.tracks[0].keys[2].ease, "in");
  assert.deepEqual(tl.tracks[1], { target: "camera", follow: "rocket", offset: [7, 2, 10] });
  assert.equal(tl.tracks[3].target, "script", "targets are slugs");
  assert.deepEqual(s.environment, { sky: "#8ec5ff", ground: true, stars: true, clouds: true });
  assert.deepEqual(s.steps.map((x) => x.at), [0, 2]);
  assert.equal(JSON.stringify(normalizeScene3D(s)), JSON.stringify(s));
  assert.equal(normalizeScene3D({ parts: [{ id: "a", type: "box" }], timeline: { tracks: [] } }).timeline, undefined);
  const huge = normalizeScene3D({ parts: [{ id: "a", type: "box" }], timeline: { tracks: Array.from({ length: 99 }, () => ({ target: "a", keys: Array.from({ length: 99 }, (_, i) => ({ t: i, pos: [0, i, 0] })) })) } });
  assert.ok(huge.timeline.tracks.length <= 24 && huge.timeline.tracks.every((t) => t.keys.length <= 32));
  const p = buildFlowPrompt({ plan: planByRules({ query: "show how a rocket flies from the ground to space in 3D", turns: 0, hasData: false, hasTemplates: false, visuals: "always" }), allowScripts: true });
  assert.match(p, /KEYFRAME ANIMATION/); assert.match(p, /"follow":"rocket"/);
});

test("placed at another part's anchor = attached to it: it becomes that part's child (unless it has a parent, or it would loop)", async () => {
  const { normalizeScene3D } = await import("../dist/index.js");
  const sp = normalizeScene3D({ parts: [
    { id: "body", type: "cylinder", size: [0.3, 0.3, 2], pos: [2, 1, 0] },
    { id: "nose", type: "cone", size: [0.3, 0.6], at: "@body.end" },
    { id: "fin", type: "box", size: [0.04, 0.4, 0.3], at: "@body.start", parent: "body" },
    { id: "tag", type: "sphere", size: [0.1], at: "@nose.end", attach: false },
  ] });
  const by = Object.fromEntries(sp.parts.map((p) => [p.id, p]));
  assert.equal(by.nose.parent, "body", "the nose rides the body");
  assert.equal(by.tag.parent, undefined, "attach:false keeps it free");
  assert.ok(Math.abs(by.nose.pos[0] - 2) < 1e-6 && by.nose.pos[1] > 1.9, "world placement is unchanged by the link");
});

test("falcon-9: everything bolted to the first stage is its child; the fairing rides the second stage; world placement unchanged", async () => {
  const { normalizeScene3D } = await import("../dist/index.js");
  const sp = normalizeScene3D({ asset: "falcon-9" });
  const by = Object.fromEntries(sp.parts.map((p) => [p.id, p]));
  for (const id of ["interstage", "engine-center", "exhaust", "leg", "stripe"]) assert.equal(by[id].parent, "stage-1", id);
  assert.equal(by.fairing.parent, "stage-2");
  assert.equal(by["stage-2"].parent, undefined, "the second stage separates");
  assert.ok(sp.parts.filter((p) => p.group === "engines").every((p) => p.parent === "stage-1"), "all nine engines");
  assert.deepEqual(by.interstage.pos, [0, 5.17, 0]); assert.deepEqual(by.fairing.pos, [0, 7.55, 0]);
});

test("motion is literal: a spin with no pivot turns each copy about its own centre; one pivot (anim.pivot, rig \"at\", a spinning parent) makes one rotor", async () => {
  const { normalizeScene3D, inspectScene } = await import("../dist/index.js");
  const blade = { id: "blade", type: "box", size: [0.12, 1.1, 0.03], pos: [0, 0.7, 0] };
  const each = normalizeScene3D({ parts: [{ ...blade, anim: { type: "spin", axis: "z", speed: 3 } }], ops: [{ op: "radial", of: "blade", count: 8, axis: "z" }] });
  assert.ok(each.parts.every((b) => b.anim.pivot === undefined), "nothing decides on the author's behalf that the copies form a rotor");
  assert.ok(inspectScene(each).issues.some((i) => i.rule === "self-spinning-copies"), "but the review is told, with the ring centre");
  const pivot = normalizeScene3D({ parts: [{ ...blade, anim: { type: "spin", axis: "z", speed: 3, pivot: [0, 0, 0] } }], ops: [{ op: "radial", of: "blade", count: 8, axis: "z" }] });
  assert.ok(pivot.parts.every((b) => JSON.stringify(b.anim.pivot) === "[0,0,0]" && b.anim.axisVec[2] === 1), "a pivot on the pattern axis is shared by every copy");
  const rig = normalizeScene3D({ parts: [blade], ops: [{ op: "radial", of: "blade", count: 4, axis: "z" }], rig: [{ turn: "blade", axis: "z", at: [0, 0, 0] }] });
  assert.ok(rig.parts.every((b) => JSON.stringify(b.anim.pivot) === "[0,0,0]"), "a rig turn with \"at\" is one rotor");
  const hub = normalizeScene3D({ space: "world", parts: [{ id: "hub", type: "cylinder", size: [0.3, 0.3, 0.4], axis: "z", anim: { type: "spin", axis: "z" } }, { ...blade, parent: "hub" }], ops: [{ op: "radial", of: "blade", count: 4, axis: "z" }] });
  assert.ok(hub.parts.filter((p) => p.id.startsWith("blade")).every((b) => b.parent === "hub" && JSON.stringify(b.anim.pivot) === "[0,0,0]"), "children of a spinning hub turn about the hub");
  const own = normalizeScene3D({ parts: [{ id: "planet", type: "cylinder", size: [0.3, 0.3, 0.1], pos: [1, 0, 0], anim: { type: "spin", axis: "self" } }], ops: [{ op: "radial", of: "planet", count: 3, axis: "y" }] });
  assert.ok(own.parts.every((p) => p.anim.pivot === undefined), "\"axis\": \"self\" is each part on its own axle");
  assert.ok(!inspectScene(own).issues.some((i) => i.rule === "self-spinning-copies"), "and is not flagged");
});

test("a shell is what the modifier says (a closed hollow solid, whatever its name or thickness); an open tube is a lathe or a pipe, written as one", async () => {
  const { normalizeScene3D } = await import("../dist/index.js");
  const s = normalizeScene3D({ parts: [
    { id: "nacelle", type: "cylinder", size: [1.5, 1.5, 6], axis: "z", modifiers: [{ mod: "shell", t: 0.06 }] },
    { id: "glass", type: "cylinder", size: [0.5, 0.45, 1.2], modifiers: [{ mod: "shell", t: 0.03 }] },
    { id: "duct", type: "lathe", points: [[1.5, -3], [1.5, 3], [1.44, 3], [1.44, -3]] },
  ] });
  const by = Object.fromEntries(s.parts.map((p) => [p.id, p]));
  assert.equal(by.nacelle.type, "sdf", "a shell modifier hollows the solid; it is not turned into something else");
  assert.equal(by.glass.type, "sdf", "a name does not change what is built");
  assert.ok(by.nacelle.quat, "keeps its authored axis");
  assert.equal(by.duct.type, "lathe");
  assert.ok(by.duct.points.every((q) => q[0] > 1.4), "the author's open profile is kept exactly");
});

test("a radial pattern copies the part exactly as written: no part is turned because it looks like a blade", async () => {
  const { normalizeScene3D } = await import("../dist/index.js");
  for (const id of ["fanblade", "aube", "crate", "x1"]) {
    const s = normalizeScene3D({ parts: [{ id, type: "box", size: [1.5, 0.5, 0.08], pos: [0, 0.95, -3] }], ops: [{ op: "radial", of: id, count: 6, axis: "z", center: [0, 0, -3] }] });
    assert.equal(s.parts.find((p) => p.id === id).quat, undefined, `${id}: kept as written`);
    assert.equal(s.parts.length, 6);
  }
  const turned = normalizeScene3D({ parts: [{ id: "blade", type: "box", size: [1.5, 0.5, 0.08], pos: [0, 0.95, -3], rot: [0, 0, 90] }], ops: [{ op: "radial", of: "blade", count: 6, axis: "z", center: [0, 0, -3] }] });
  assert.deepEqual(turned.parts.find((p) => p.id === "blade").rot, [0, 0, 90], "the author turns it, explicitly");
});

