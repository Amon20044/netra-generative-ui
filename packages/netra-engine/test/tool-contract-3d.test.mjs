// The 3D tool contract: nothing a model writes is changed or dropped silently, roles say what a part is, and the inspector checks
// meaning (labels, motion, enclosures, the view) as well as geometry. Each check fires on a bad scene and stays silent on the good one.
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeScene3D, normalizeScene3DReport, inspectScene, SCENE3D_ASSETS } from "../dist/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";

async function* chunks(t, n = 9) { for (let i = 0; i < t.length; i += n) yield t.slice(i, i + n); }
const collect = async (r) => { const o = []; for await (const e of readArtifactStream(r)) o.push(e); return o; };
const lost = (spec) => normalizeScene3DReport(spec).repairs.filter((r) => r.kind === "lost").map((r) => r.message);
const fixed = (spec) => normalizeScene3DReport(spec).repairs.filter((r) => r.kind === "fixed").map((r) => r.message);
const rules = (spec, sev) => inspectScene(spec).issues.filter((i) => !sev || i.severity === sev).map((i) => i.rule);

test("repairs: everything the normaliser drops or ignores is reported as lost, with what to do instead", () => {
  assert.match(lost({ parts: [{ id: "g", type: "sprocket" }] })[0], /unknown type "sprocket"; use one of box, sphere/);
  assert.equal(normalizeScene3D({ parts: [{ id: "g", type: "sprocket" }, { id: "b", type: "box" }] }).parts.length, 1, "an unknown shape is not drawn as a stand-in");
  assert.match(lost({ parts: [{ id: "a", type: "box" }], ops: [{ op: "radial", of: "blades", count: 4 }] })[0], /names "blades", which is not a part.*ids: a/);
  assert.match(lost({ parts: [{ id: "a", type: "box" }], ops: [{ op: "twist", of: "a" }] })[0], /op "twist" is not an op/);
  assert.match(lost({ parts: Array.from({ length: 330 }, (_, i) => ({ id: `p${i}`, type: "box", pos: [i, 0, 0] })) })[0], /330 parts were written; only the first 320/);
  assert.match(lost({ parts: [{ id: "a", type: "box" }, { id: "b", type: "box", at: "@nope.top" }] }).join(" "), /b: .*(not a known anchor|not placed)/);
  assert.match(lost({ parts: [{ id: "a", type: "box", parent: "ghost" }, { id: "b", type: "box" }] })[0], /parent "ghost" is not a part, so it and everything attached to it was not placed/);
  assert.match(lost({ parts: [{ id: "a", type: "box", space: 1 }], space: "upside" })[0], /"space" must be "world" or "local"/);
  assert.match(lost({ asset: "time-machine" })[0], /"time-machine" is not a catalogue asset/);
  assert.match(lost({ parts: [{ id: "a", type: "sdf", sdf: { nonsense: 1 } }, { id: "b", type: "box" }] })[0], /sdf tree is not valid/);
  assert.match(lost({ parts: [{ id: "hull", type: "box" }], ops: [{ op: "subtract", of: "hull", with: "porthole" }] })[0], /"with" names no existing part/);
  assert.deepEqual(lost({ parts: [{ id: "a", type: "box" }, { id: "b", type: "sphere", pos: [0, 1, 0] }] }), [], "a clean scene reports nothing");
});

test("repairs: the few deterministic rewrites are reported as fixed (never silent), and reporting never changes the result", () => {
  const two = { parts: [{ id: "door", type: "box", size: [1, 2, 0.1] }], timeline: { duration: 4, tracks: [{ target: "door", keys: [{ t: 0, rot: [0, 0, 0] }, { t: 2, rot: [0, 90, 0] }] }, { target: "door", keys: [{ t: 2, pos: [0, 0, 0] }, { t: 4, pos: [1, 0, 0] }] }] } };
  assert.match(fixed(two)[0], /two timeline tracks moved "door"; they were merged into one/);
  assert.equal(normalizeScene3D(two).timeline.tracks.length, 1);
  assert.match(lost({ parts: [{ id: "a", type: "box" }, { id: "a", type: "box", pos: [0, 2, 0] }] })[0], /both called "a": the second is now "a-2"/);
  const jet = { parts: [{ id: "casing", type: "cylinder", size: [1.5, 1.5, 6], axis: "z", modifiers: [{ mod: "shell", t: 0.06 }] }, { id: "fanblade", type: "box", size: [1.5, 0.5, 0.08], pos: [0, 0.95, -3], anim: { type: "spin", axis: "z" } }], ops: [{ op: "radial", of: "fanblade", count: 8, axis: "z", center: [0, 0, -3] }] };
  assert.deepEqual(normalizeScene3DReport(jet).repairs, [], "a valid scene is built as written: nothing to report");
  assert.equal(JSON.stringify(normalizeScene3DReport(jet).spec), JSON.stringify(normalizeScene3D(jet)), "reporting never changes the result");
});

test("hand-written copies on a ring that each spin are kept as written and flagged for review; a row of wheels on their own axles is not flagged", () => {
  const fan = { parts: Array.from({ length: 6 }, (_, k) => ({ id: `blade${k + 1}`, type: "box", size: [0.1, 0.8, 0.02], pos: [Math.cos((k * Math.PI) / 3) * 0.6, Math.sin((k * Math.PI) / 3) * 0.6 + 2, 0], rot: [0, 0, k * 60 - 90], anim: { type: "spin", axis: "z", speed: 2 } })) };
  const s = normalizeScene3D(fan);
  assert.ok(s.parts.every((p) => p.anim.pivot === undefined), "no pivot is invented");
  const hit = inspectScene(fan).issues.find((i) => i.rule === "self-spinning-copies");
  assert.ok(hit && /ring centre \[0, 2, 0\]/.test(hit.message), hit?.message);
  const renamed = { parts: fan.parts.map((p, k) => ({ ...p, id: ["n", "q", "z", "a", "m", "x"][k] })) };
  assert.ok(rules(renamed).includes("self-spinning-copies"), "the same geometry under unrelated names is the same finding");
  const wheels = { parts: [0, 1, 2, 3].map((k) => ({ id: `wheel${k + 1}`, type: "cylinder", size: [0.3, 0.3, 0.1], axis: "z", pos: [k * 1.2, 0.3, 0], anim: { type: "spin", axis: "z" } })) };
  assert.ok(normalizeScene3D(wheels).parts.every((p) => p.anim.pivot === undefined));
  assert.ok(!rules(wheels).includes("self-spinning-copies"), "wheels in a row each turn on their own axle");
});

test("roles: a role is validated and kept; only \"enclosure\" (see-through) and \"ground\" (fixed) change behaviour, and no role or name changes geometry", () => {
  const radial = (part) => normalizeScene3D({ parts: [part], ops: [{ op: "radial", of: part.id, count: 6, axis: "z" }] }).parts.find((p) => p.id === part.id);
  assert.equal(radial({ id: "aube", role: "blade", type: "box", size: [1.5, 0.5, 0.08], pos: [0, 0.95, 0] }).quat, undefined, "a blade role does not turn the part");
  assert.equal(radial({ id: "aube", role: "blade", type: "box", size: [1.5, 0.5, 0.08], pos: [0, 0.95, 0] }).role, "blade");
  const shell = (role) => normalizeScene3D({ parts: [{ id: "glass-pipe", ...(role ? { role } : {}), type: "cylinder", size: [0.3, 0.3, 2], modifiers: [{ mod: "shell", t: 0.02 }] }] }).parts[0].type;
  assert.deepEqual([shell(), shell("duct"), shell("vessel")], ["sdf", "sdf", "sdf"], "the same modifier builds the same solid whatever the role");
  assert.equal(normalizeScene3D({ parts: [{ id: "a", type: "box", role: "wizard" }] }).parts[0].role, undefined, "unknown roles are dropped");
  const box = { id: "housing", type: "box", size: [3, 2, 2] }, inner = { id: "motor", type: "cylinder", size: [0.4, 0.4, 0.8], label: "Motor" };
  assert.ok(rules({ parts: [box, inner] }, "warn").includes("hidden-label"));
  assert.ok(!rules({ parts: [{ ...box, role: "enclosure" }, inner] }).includes("hidden-label"), "an enclosure is drawn see-through");
  assert.ok(!rules({ parts: [{ ...box, seeThrough: true }, inner] }).includes("hidden-label"), "so is anything marked seeThrough");
});

test("inspect: each new rule fires on its defect and stays silent on the corrected scene", () => {
  const casing = { id: "casing", type: "lathe", points: [[1.5, -3], [1.5, 3], [1.44, 3], [1.44, -3]], axis: "z" };
  const blade = (len) => ({ id: "fanblade", type: "box", size: [0.4, len, 0.05], pos: [0, 0.2 + len / 2, -2] });
  assert.ok(rules({ parts: [casing, blade(1.6)], ops: [{ op: "radial", of: "fanblade", count: 6, axis: "z", center: [0, 0, -2] }] }).includes("pokes-through"));
  assert.ok(!rules({ parts: [casing, blade(1.1)], ops: [{ op: "radial", of: "fanblade", count: 6, axis: "z", center: [0, 0, -2] }] }).includes("pokes-through"));

  const box = { id: "housing", type: "box", size: [3, 2, 2] };
  const inner = { id: "motor", type: "cylinder", size: [0.4, 0.4, 0.8], label: "Motor" };
  assert.ok(rules({ parts: [box, inner] }, "warn").includes("hidden-label"));
  assert.ok(!rules({ parts: [{ ...box, role: "enclosure" }, inner] }).includes("hidden-label"), "a declared enclosure is drawn see-through");
  assert.ok(!rules({ parts: [{ ...box, material: "glass" }, inner] }).includes("hidden-label"));
  assert.deepEqual(rules({ parts: [box, inner, { id: "gear", type: "torus", size: [0.3, 0.05], pos: [1, 0, 0], label: "Gear" }] }, "warn").filter((r) => r === "hidden-label"), ["hidden-label"], "nothing is made see-through unless declared, so the finding stays a warning");

  const long = { parts: [{ id: "rod", type: "box", size: [0.4, 0.4, 6] }] };
  assert.ok(rules({ ...long, view: "front" }, "info").includes("end-on-view"));
  assert.ok(!rules({ ...long, view: "side" }).includes("end-on-view"));

  const tiny = { parts: [{ id: "body", type: "box", size: [8, 4, 4] }, { id: "pin", type: "sphere", size: [0.005], pos: [5, 0, 0], label: "Pin" }] };
  assert.ok(rules(tiny).includes("invisible-anchor"));
  assert.ok(!rules({ parts: [tiny.parts[0], { ...tiny.parts[1], size: [0.2] }] }).includes("invisible-anchor"));

  const ring = { parts: [0, 1, 2, 3].map((k) => ({ id: `vane${k + 1}`, type: "box", size: [0.1, 0.6, 0.02], pos: [Math.cos(k * Math.PI / 2) * 2, 1, Math.sin(k * Math.PI / 2) * 2], anim: { type: "spin", axis: "y" } })) };
  assert.ok(rules(ring).includes("self-spinning-copies"));
  const scattered = { parts: [[0, 0, 0], [3, 0, 0], [0, 0, 4], [5, 1, 2]].map((p, k) => ({ id: `vane${k + 1}`, type: "box", size: [0.1, 0.6, 0.02], pos: p, anim: { type: "spin", axis: "y" } })) };
  assert.ok(!rules(scattered).includes("self-spinning-copies"), "copies that are not on a ring are not a rotor");

  const far = { parts: [{ id: "wheel", type: "cylinder", size: [0.3, 0.3, 0.1], pos: [6, 0.3, 0], anim: { type: "spin", axis: "z", pivot: [0, 0, 0] } }, { id: "car", type: "box", size: [7, 1, 2], pos: [3, 1, 0] }] };
  assert.ok(rules(far).includes("far-pivot"));
  assert.ok(!rules({ parts: [{ ...far.parts[0], anim: { type: "spin", axis: "z", pivot: [6, 0.3, 0] } }, far.parts[1]] }).includes("far-pivot"));

  const fight = { parts: [{ id: "door", type: "box", size: [1, 2, 0.1], anim: { type: "swing", axis: "y" } }], timeline: { duration: 4, tracks: [{ target: "door", keys: [{ t: 0, rot: [0, 0, 0] }, { t: 4, rot: [0, 90, 0] }] }] } };
  assert.ok(rules(fight).includes("motion-conflict"));
  assert.ok(!rules({ ...fight, parts: [{ ...fight.parts[0], anim: undefined }] }).includes("motion-conflict"));

  const giant = { parts: [...Array.from({ length: 5 }, (_, k) => ({ id: `bolt${k}`, type: "cylinder", size: [0.05, 0.05, 0.2], pos: [k * 0.3, 0, 0] })), { id: "blade", type: "box", size: [60, 0.2, 0.05], pos: [0, 1, 0] }] };
  assert.ok(rules(giant).includes("scale-ratio"));
  assert.ok(!rules({ parts: [...giant.parts.slice(0, 5), { id: "plate", type: "box", size: [1.5, 0.2, 0.5], pos: [0.6, 0.3, 0] }] }).includes("scale-ratio"));
});

test("inspect: the new rules raise nothing on any catalogue model (regression guard against false positives)", () => {
  const NEW = new Set(["pokes-through", "hidden-label", "end-on-view", "invisible-anchor", "self-spinning-copies", "far-pivot", "motion-conflict", "scale-ratio", "coincident-copies", "detached-child"]);
  for (const id of Object.keys(SCENE3D_ASSETS)) {
    const s = normalizeScene3D({ asset: id });
    if (!s) continue;
    const found = inspectScene(s).issues.filter((i) => NEW.has(i.rule));
    assert.deepEqual(found, [], `${id}: ${JSON.stringify(found)}`);
  }
});

test("flow: what the builder lost goes back once with the reason; what was fixed is only reported (no extra round)", async () => {
  const scene = (ops) => `<netra-ui title="Fan" use="scene3d">${JSON.stringify({ parts: [{ id: "hub", type: "cylinder", size: [0.3, 0.3, 0.3], axis: "z", label: "Hub" }, { id: "blade", type: "box", size: [0.2, 0.9, 0.03], pos: [0, 0.6, 0], label: "Blade", anim: { type: "spin", axis: "z" } }], ops })}</netra-ui>`;
  // the broken op stays in the scene, so it is re-measured like any problem: a correction must remove it, not only add a ring beside it
  const pivot = `{"op":"update","id":"blade","set":{"anim":{"type":"spin","axis":"z","pivot":[0,0,0]}}}`;
  const retarget = `{"op":"op.update","of":"blades","kind":"radial","set":{"of":"blade"}}`;
  const correct = `[${pivot},${retarget}]`;
  const run = async (body, replies = [correct]) => {
    const seen = [];
    const events = await collect(createArtifactStreamResponse({
      messages: [{ role: "user", content: "build a fan in 3D" }], allowScripts: true, smartIntent: false, review: false, review3d: 2, ensureVisual: false,
      generateTextStream: async (a) => {
        seen.push(a);
        if (seen.length === 1) return chunks("Here it is.\n\n" + body);
        const id = /scene id=(\S+)/.exec(a.messages.at(-1).content)?.[1];
        return chunks(`<netra-ui use="scene3d" edit="${id}">${replies[Math.min(seen.length - 2, replies.length - 1)]}</netra-ui>`);
      },
    }));
    const done = (sid) => events.find((e) => e.type === "stage" && e.id === sid && e.status !== "start")?.detail ?? "";
    return { seen, events, done, replaced: events.filter((e) => e.type === "artifact_replace") };
  };
  const broken = scene([{ op: "radial", of: "blades", count: 5, axis: "z" }]);
  const bad = await run(broken);
  assert.equal(bad.seen.length, 2, "one corrective round for a lost op");
  assert.match(bad.seen[1].messages.at(-1).content, /not built as written: op radial names "blades", which is not a part/);
  assert.equal(bad.replaced.length, 1, "a correction that removes the measured loss lands");
  assert.equal(bad.replaced[0].data.parts.filter((p) => p.id.startsWith("blade")).length, 5);
  assert.match(bad.done("look-1"), /^fixed 1 of 1 measured problems$/);
  assert.match(bad.done("review-summary"), /1 measured problem -> 0, all fixed/);
  // adding a ring beside the broken op leaves the loss in the scene: no measured gain, so nothing lands and nothing is claimed
  const beside = await run(broken, [`[${pivot},{"op":"op.add","opdef":{"op":"radial","of":"blade","count":5,"axis":"z"}}]`]);
  assert.equal(beside.replaced.length, 0);
  assert.match(beside.done("look-1"), /no improvement: the patch did not reduce the measured problems \(score 1 -> 1\)/);
  // an invalid correction is not a stall: its exact errors go back once more
  const retry = await run(broken, [`[{"op":{"op":"radial","of":"blade"}}]`, correct]);
  assert.equal(retry.seen.length, 3);
  assert.match(retry.seen[2].messages.at(-1).content, /did not land: your patches were rejected: #0 \?: "op" must be the patch name as a string \(an op definition goes in "opdef"/);
  assert.equal(retry.replaced.length, 1);
  // an input dropped while building (a material name that does not exist) leaves nothing to re-measure: it is sent back, and the
  // trail says a correction answered it, never that it was fixed
  const brass = await run(`<netra-ui title="Fan" use="scene3d">${JSON.stringify({ parts: [{ id: "hub", type: "cylinder", size: [0.3, 0.3, 0.3], axis: "z", label: "Hub", material: "brass" }] })}</netra-ui>`, [`[{"op":"update","id":"hub","set":{"material":"metal","color":"#b5a642"}}]`]);
  assert.match(brass.seen[1].messages.at(-1).content, /not built as written: hub: "material": "brass" is not a material/);
  assert.equal(brass.replaced.length, 1);
  assert.match(brass.done("look-1"), /^1 dropped input sent back and answered by a correction \(not re-measurable\)$/);
  const ignored = await run(`<netra-ui title="Fan" use="scene3d">${JSON.stringify({ parts: [{ id: "hub", type: "cylinder", size: [0.3, 0.3, 0.3], axis: "z", label: "Hub", material: "brass" }] })}</netra-ui>`, ["OK"]);
  assert.equal(ignored.replaced.length, 0);
  assert.match(ignored.done("review-summary"), /1 dropped input sent back, 1 unanswered/);
  // a valid rotor (one shared pivot) with two timeline tracks on the hub: merging them is a reported fix, not a reason to ask again
  const good = await run(`<netra-ui title="Fan" use="scene3d">${JSON.stringify({ parts: [{ id: "hub", type: "cylinder", size: [0.3, 0.3, 0.3], axis: "z", label: "Hub" }, { id: "blade", type: "box", size: [0.2, 0.9, 0.03], pos: [0, 0.6, 0], label: "Blade", anim: { type: "spin", axis: "z", pivot: [0, 0, 0] } }], ops: [{ op: "radial", of: "blade", count: 5, axis: "z" }], timeline: { duration: 4, tracks: [{ target: "hub", keys: [{ t: 0, pos: [0, 0, 0] }, { t: 2, pos: [0, 0.1, 0] }] }, { target: "hub", keys: [{ t: 2, rot: [0, 0, 0] }, { t: 4, rot: [0, 0, 30] }] }] } })}</netra-ui>`);
  assert.equal(good.seen.length, 1, "automatic fixes never cost another model call");
  const stage = good.events.find((e) => e.type === "stage" && /^repairs-/.test(e.id) && e.detail);
  assert.ok(stage && /fixed automatically/.test(stage.detail ?? ""), "the fix is visible in the agent trail: " + JSON.stringify(good.events.filter((e) => e.type === "stage").map((e) => [e.id, e.detail])));
});

test("inspect: a labelled part no sight line escapes from is reported, measured by ray casting the real meshes", () => {
  const lamp = (hood) => ({ parts: [
    { id: "housing", type: "box", size: [0.6, 0.6, 0.3], pos: [0, 0, 0], material: "dark" },
    { id: "lamp", label: "Lamp", type: "sphere", size: [0.2], pos: [0, 0, 0.2], material: "emissive", color: "#ff2d2d" },
    { id: "hood", ...hood, pos: [0, 0, 0.3], axis: "z", material: "dark" },
  ] });
  const hidden = (spec) => inspectScene(spec).issues.filter((i) => i.rule === "hidden-label").map((i) => i.id);
  assert.deepEqual(hidden(lamp({ type: "cylinder", size: [0.26, 0.26, 0.3], modifiers: [{ mod: "shell", t: 0.03 }] })), ["lamp"], "a sealed hood (shell) caps the lamp");
  assert.deepEqual(hidden(lamp({ type: "lathe", points: [[0.24, -0.15], [0.26, -0.15], [0.26, 0.15], [0.24, 0.15]] })), [], "an open lathe hood leaves the front open");
  const bond = { parts: [
    { id: "a", label: "A", type: "sphere", size: [0.35], pos: [0, 0, 0] },
    { id: "b", label: "B", type: "sphere", size: [0.25], pos: [1.4, 0, 0] },
    { id: "bond", label: "Bond", type: "cylinder", size: [0.07, 0.07, 1.4], pos: [0.7, 0, 0], axis: "x" },
  ] };
  assert.deepEqual(hidden(bond), [], "a rod buried at both ends but bare in the middle can be seen");
});

test("op set changes a copy's own fields (size, look, motion) and reports what it cannot change; its own keys are never reported", () => {
  const { spec, repairs } = normalizeScene3DReport({
    parts: [{ id: "tube", type: "pipe", size: [0.05, 0.04, 1], pos: [0.6, 0, 0], material: "metal" }],
    ops: [
      { op: "ring", of: "tube", count: 3, radius: 0.6, axis: "y" },
      { op: "set", of: "tube-2", size: [0.05, 0.04, 0.7] },
      { op: "set", of: "tube-3", color: "#123456", pos: [0, 0, 0], parent: "tube" },
    ],
  });
  const by = Object.fromEntries(spec.parts.map((p) => [p.id, p]));
  assert.deepEqual(by["tube-2"].size, [0.05, 0.04, 0.7], "the size the model wrote for one copy");
  assert.deepEqual(by["tube-1"].size, [0.05, 0.04, 1]);
  assert.equal(by["tube-3"].color, "#123456");
  assert.ok(Math.hypot(by["tube-3"].pos[0], by["tube-3"].pos[2]) > 0.5, "set never moved the copy off its ring");
  const lost = repairs.filter((r) => r.kind === "lost").map((r) => r.message);
  assert.deepEqual(lost, ['op set on "tube-3": "pos", "parent" cannot be changed by set (it never moves, re-parents or re-types a part; give the part its own placement), so they were ignored']);
  assert.ok(!lost.some((m) => /"op" is not a part property|"of" is not a part property/.test(m)));
  // an invalid value is reported by the part's own audit, and the field keeps its value
  const bad = normalizeScene3DReport({ parts: [{ id: "a", type: "box", size: [1, 1, 1] }], ops: [{ op: "set", of: "a", material: "brass" }] });
  assert.match(bad.repairs.map((r) => r.message).join("; "), /"material": "brass" is not a material/);
});
