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
  assert.match(lost({ parts: [{ id: "g", type: "sprocket" }] })[0], /unknown type "sprocket" was drawn as a sphere/);
  assert.match(lost({ parts: [{ id: "a", type: "box" }], ops: [{ op: "radial", of: "blades", count: 4 }] })[0], /names "blades", which is not a part.*ids: a/);
  assert.match(lost({ parts: [{ id: "a", type: "box" }], ops: [{ op: "twist", of: "a" }] })[0], /op "twist" is not an op/);
  assert.match(lost({ parts: Array.from({ length: 330 }, (_, i) => ({ id: `p${i}`, type: "box", pos: [i, 0, 0] })) })[0], /330 parts were written; only the first 320/);
  assert.match(lost({ parts: [{ id: "a", type: "box" }, { id: "b", type: "box", at: "@nope.top" }] }).join(" "), /b: .*(not a known anchor|not placed)/);
  assert.match(lost({ parts: [{ id: "a", type: "box", parent: "ghost" }] })[0], /its parent "ghost" does not exist/);
  assert.match(lost({ parts: [{ id: "a", type: "sdf", sdf: { nonsense: 1 } }, { id: "b", type: "box" }] })[0], /sdf tree is not valid/);
  assert.match(lost({ parts: [{ id: "hull", type: "box" }], ops: [{ op: "subtract", of: "hull", with: "porthole" }] })[0], /"with" names no existing part/);
  assert.deepEqual(lost({ parts: [{ id: "a", type: "box" }, { id: "b", type: "sphere", pos: [0, 1, 0] }] }), [], "a clean scene reports nothing");
});

test("repairs: automatic corrections are reported as fixed (never silent), and the scene is unchanged by reporting", () => {
  const jet = { parts: [{ id: "casing", type: "cylinder", size: [1.5, 1.5, 6], axis: "z", modifiers: [{ mod: "shell", t: 0.06 }] }, { id: "fanblade", type: "box", size: [1.5, 0.5, 0.08], pos: [0, 0.95, -3], anim: { type: "spin", axis: "z" } }], ops: [{ op: "radial", of: "fanblade", count: 8, axis: "z", center: [0, 0, -3] }] };
  const f = fixed(jet).join("\n");
  assert.match(f, /thin shell of a cylinder was built as an exact open tube/);
  assert.match(f, /turned to point out from the hub/);
  assert.match(f, /spin together about the pattern centre/);
  assert.match(fixed({ parts: [{ id: "a", type: "box" }, { id: "a", type: "box", pos: [0, 2, 0] }] })[0], /both called "a": the second is now "a-2"/);
  assert.equal(JSON.stringify(normalizeScene3DReport(jet).spec), JSON.stringify(normalizeScene3D(jet)), "reporting never changes the result");
});

test("repairs: hand-written copies on a circle that each spin become one rotor (shared pivot); a row of spinning wheels does not", () => {
  const fan = { parts: Array.from({ length: 6 }, (_, k) => ({ id: `blade${k + 1}`, type: "box", size: [0.1, 0.8, 0.02], pos: [Math.cos((k * Math.PI) / 3) * 0.6, Math.sin((k * Math.PI) / 3) * 0.6 + 2, 0], rot: [0, 0, k * 60 - 90], anim: { type: "spin", axis: "z", speed: 2 } })) };
  const s = normalizeScene3D(fan);
  assert.ok(s.parts.every((p) => JSON.stringify(p.anim.pivot) === "[0,2,0]"), "all turn about the hub centre");
  assert.ok(!rules(fan).includes("self-spinning-copies"), "fixed, so not reported as a defect");
  const wheels = { parts: [0, 1, 2, 3].map((k) => ({ id: `wheel${k + 1}`, type: "cylinder", size: [0.3, 0.3, 0.1], axis: "z", pos: [k * 1.2, 0.3, 0], anim: { type: "spin", axis: "z" } })) };
  assert.ok(normalizeScene3D(wheels).parts.every((p) => p.anim.pivot === undefined), "wheels in a row each turn on their own axle");
});

test("roles: what a part IS decides, not its name (a non-English blade radiates, a 'glass' duct stays open, a named vessel keeps its floor)", () => {
  const aube = normalizeScene3D({ parts: [{ id: "aube", role: "blade", type: "box", size: [1.5, 0.5, 0.08], pos: [0, 0.95, 0] }], ops: [{ op: "radial", of: "aube", count: 6, axis: "z" }] });
  assert.deepEqual(aube.parts.find((p) => p.id === "aube").quat, [0, 0, 0.70711, 0.70711]);
  const notBlade = normalizeScene3D({ parts: [{ id: "fanblade", role: "shaft", type: "box", size: [1.5, 0.5, 0.08], pos: [0, 0.95, 0] }], ops: [{ op: "radial", of: "fanblade", count: 6, axis: "z" }] });
  assert.equal(notBlade.parts.find((p) => p.id === "fanblade").quat, undefined, "an explicit role overrides the name");
  const pipe = normalizeScene3D({ parts: [{ id: "glass-pipe", role: "duct", type: "cylinder", size: [0.3, 0.3, 2], modifiers: [{ mod: "shell", t: 0.02 }] }] }).parts[0];
  assert.ok(pipe.points.every((q) => q[0] > 0), "a duct is open at both ends even if its name says glass");
  const jar = normalizeScene3D({ parts: [{ id: "x1", role: "vessel", type: "cylinder", size: [0.3, 0.3, 1], modifiers: [{ mod: "shell", t: 0.02 }] }] }).parts[0];
  assert.ok(jar.points.some((q) => q[0] === 0), "a vessel has a floor");
  assert.equal(normalizeScene3D({ parts: [{ id: "a", type: "box", role: "wizard" }] }).parts[0].role, undefined, "unknown roles are dropped");
});

test("inspect: each new rule fires on its defect and stays silent on the corrected scene", () => {
  const casing = { id: "casing", type: "cylinder", size: [1.5, 1.5, 6], axis: "z", modifiers: [{ mod: "shell", t: 0.06 }] };
  const blade = (len) => ({ id: "fanblade", type: "box", size: [0.4, len, 0.05], pos: [0, 0.2 + len / 2, -2] });
  assert.ok(rules({ parts: [casing, blade(1.6)], ops: [{ op: "radial", of: "fanblade", count: 6, axis: "z", center: [0, 0, -2] }] }).includes("pokes-through"));
  assert.ok(!rules({ parts: [casing, blade(1.1)], ops: [{ op: "radial", of: "fanblade", count: 6, axis: "z", center: [0, 0, -2] }] }).includes("pokes-through"));

  const box = { id: "housing", type: "box", size: [3, 2, 2] };
  const inner = { id: "motor", type: "cylinder", size: [0.4, 0.4, 0.8], label: "Motor" };
  assert.ok(rules({ parts: [box, inner] }, "warn").includes("hidden-label"));
  assert.ok(!rules({ parts: [{ ...box, role: "enclosure" }, inner] }).includes("hidden-label"), "a declared enclosure is drawn see-through");
  assert.ok(!rules({ parts: [{ ...box, material: "glass" }, inner] }).includes("hidden-label"));
  assert.deepEqual(rules({ parts: [box, inner, { id: "gear", type: "torus", size: [0.3, 0.05], pos: [1, 0, 0], label: "Gear" }] }, "warn").filter((r) => r === "hidden-label"), [], "two labelled groups: see-through automatically (info only)");

  const long = { parts: [{ id: "rod", type: "box", size: [0.4, 0.4, 6] }] };
  assert.ok(rules({ ...long, view: "front" }, "info").includes("end-on-view"));
  assert.ok(!rules({ ...long, view: "side" }).includes("end-on-view"));

  const tiny = { parts: [{ id: "body", type: "box", size: [8, 4, 4] }, { id: "pin", type: "sphere", size: [0.005], pos: [5, 0, 0], label: "Pin" }] };
  assert.ok(rules(tiny).includes("invisible-anchor"));
  assert.ok(!rules({ parts: [tiny.parts[0], { ...tiny.parts[1], size: [0.2] }] }).includes("invisible-anchor"));

  const scattered = { parts: [[0, 0, 0], [3, 0, 0], [0, 0, 4], [5, 1, 2]].map((p, k) => ({ id: `vane${k + 1}`, type: "box", size: [0.1, 0.6, 0.02], pos: p, anim: { type: "spin", axis: "y" } })) };
  assert.ok(rules(scattered).includes("self-spinning-copies"));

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
  const NEW = new Set(["pokes-through", "hidden-label", "end-on-view", "invisible-anchor", "self-spinning-copies", "far-pivot", "motion-conflict", "scale-ratio"]);
  for (const id of Object.keys(SCENE3D_ASSETS)) {
    const s = normalizeScene3D({ asset: id });
    if (!s) continue;
    const found = inspectScene(s).issues.filter((i) => NEW.has(i.rule));
    assert.deepEqual(found, [], `${id}: ${JSON.stringify(found)}`);
  }
});

test("flow: what the builder lost goes back once with the reason; what was fixed is only reported (no extra round)", async () => {
  const scene = (ops) => `<netra-ui title="Fan" use="scene3d">${JSON.stringify({ parts: [{ id: "hub", type: "cylinder", size: [0.3, 0.3, 0.3], axis: "z", label: "Hub" }, { id: "blade", type: "box", size: [0.2, 0.9, 0.03], pos: [0, 0.6, 0], label: "Blade", anim: { type: "spin", axis: "z" } }], ops })}</netra-ui>`;
  const run = async (body) => {
    const seen = [];
    const events = await collect(createArtifactStreamResponse({
      messages: [{ role: "user", content: "build a fan in 3D" }], allowScripts: true, smartIntent: false, review: false, review3d: 2, ensureVisual: false,
      generateTextStream: async (a) => {
        seen.push(a);
        if (seen.length === 1) return chunks("Here it is.\n\n" + body);
        const id = /scene id=(\S+)/.exec(a.messages.at(-1).content)?.[1];
        return chunks(`<netra-ui use="scene3d" edit="${id}">[{"op":"op.add","op":{"op":"radial","of":"blade","count":5,"axis":"z"}}]</netra-ui>`);
      },
    }));
    return { seen, events };
  };
  const bad = await run(scene([{ op: "radial", of: "blades", count: 5, axis: "z" }]));
  assert.equal(bad.seen.length, 2, "one corrective round for a lost op");
  assert.match(bad.seen[1].messages.at(-1).content, /not built as written: op radial names "blades", which is not a part/);
  const good = await run(scene([{ op: "radial", of: "blade", count: 5, axis: "z" }]));
  assert.equal(good.seen.length, 1, "automatic fixes never cost another model call");
  const stage = good.events.find((e) => e.type === "stage" && /^repairs-/.test(e.id) && e.detail);
  assert.ok(stage && /fixed automatically/.test(stage.detail ?? ""), "the fix is visible in the agent trail: " + JSON.stringify(good.events.filter((e) => e.type === "stage").map((e) => [e.id, e.detail])));
});
