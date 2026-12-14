import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeScene3D, normalizeScene3DReport } from "../dist/three/index.js";

const near = (a, b, eps = 1e-3) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= eps);
const byId = (spec) => Object.fromEntries(spec.parts.map((p) => [p.id, p]));
const N = 6, R = 0.6;
const blades = (extra = {}) => Array.from({ length: N }, (_, i) => { const a = (i / N) * 2 * Math.PI; return { id: `blade-${i + 1}`, type: "box", size: [0.08, 0.7, 0.2], pos: [0, R * Math.cos(a), R * Math.sin(a)], rot: [(a * 180) / Math.PI, 0, 0], ...extra }; });

test("rig turn: a hub and its blades turn as one rigid rotor about the named axle", () => {
  const spec = normalizeScene3D({ space: "world", parts: [{ id: "hub", group: "fan", type: "cylinder", size: [0.3, 0.3, 0.4], axis: "x" }, ...blades({ parent: "hub" })], rig: [{ turn: "fan", axis: "x", at: "@hub.center", speed: 3 }] });
  const P = byId(spec);
  for (const p of spec.parts) { assert.equal(p.anim.type, "spin"); assert.ok(near(p.anim.axisVec, [1, 0, 0])); assert.ok(near(p.anim.pivot, [0, 0, 0])); }
  assert.equal(P.hub.anim.speed, 3);
  assert.equal(P["blade-2"].anim.inherited, true, "blades ride on the hub");
  assert.deepEqual(spec.rig, [{ verb: "turn", target: "fan", axis: "x", at: "@hub.center", speed: 3 }]);
});

test("rig turn defaults are fixed, not guessed: no \"at\" turns each target about its own centre and main axis; \"at\" gives one shared pivot", () => {
  const own = normalizeScene3D({ parts: blades(), rig: [{ turn: "blade-*" }] });
  for (const p of own.parts) assert.ok(near(p.anim.pivot ?? p.pos, p.pos), `${p.id} turns in place: ${JSON.stringify(p.anim)}`);
  const shared = normalizeScene3D({ parts: blades(), rig: [{ turn: "blade-*", axis: "x", at: [0, 0, 0] }] });
  for (const p of shared.parts) { assert.ok(near(p.anim.axisVec, [1, 0, 0]), JSON.stringify(p.anim)); assert.ok(near(p.anim.pivot, [0, 0, 0])); }
  const bad = normalizeScene3DReport({ parts: blades(), rig: [{ turn: "blade-*", axis: "sideways" }] });
  assert.ok(bad.repairs.some((r) => r.kind === "lost"), "an axis that does not parse is reported, not replaced");
});

test("rig swing: a door swings on its left edge between closed and open; a lid named by an edge swings about that edge", () => {
  const spec = normalizeScene3D({ parts: [{ id: "door", type: "box", size: [1, 2, 0.1], pos: [0, 1, 0] }, { id: "lid", type: "box", size: [1, 0.1, 0.6], pos: [3, 1, 0] }], rig: [{ swing: "door", at: "@door.left", range: [0, 80] }, { hinge: "lid", at: "@lid.back-top", range: [0, -100] }] });
  const P = byId(spec);
  assert.equal(P.door.anim.type, "swing");
  assert.ok(near(P.door.anim.pivot, [-0.5, 1, 0]));
  assert.ok(near(P.door.anim.axisVec, [0, 1, 0]));
  assert.equal(P.door.anim.amp, 40); assert.equal(P.door.anim.bias, 40);
  assert.ok(near(P.lid.anim.axisVec, [1, 0, 0]), "edge back-top runs along x");
  assert.ok(near(P.lid.anim.pivot, [3, 1.05, -0.3]));
  assert.equal(P.lid.anim.bias, -50);
});

test("rig slide: a piston and its rod move along the bore; stagger fires a row in sequence", () => {
  const spec = normalizeScene3D({ space: "world", parts: [0, 1, 2, 3].flatMap((i) => [{ id: `piston-${i + 1}`, type: "cylinder", size: [0.3, 0.3, 0.4], pos: [i, 0, 0] }, { id: `rod-${i + 1}`, type: "cylinder", size: [0.05, 0.05, 0.8], pos: [i, -0.6, 0], parent: `piston-${i + 1}` }]), rig: [{ slide: "piston-*", dir: "y", range: [0, 0.4], speed: 4, stagger: 0.25 }] });
  const P = byId(spec);
  assert.equal(P["piston-1"].anim.type, "slide");
  assert.ok(near(P["piston-1"].anim.axisVec, [0, 1, 0]));
  assert.equal(P["piston-1"].anim.amp, 0.2); assert.equal(P["piston-1"].anim.bias, 0.2);
  assert.deepEqual([1, 2, 3, 4].map((i) => +P[`piston-${i}`].anim.phase.toFixed(3)), [0, 1.571, 3.142, 4.712]);
  assert.equal(P["rod-3"].anim.inherited, true);
});

test("rig orbit: a moon circles its planet from where it was placed", () => {
  const spec = normalizeScene3D({ parts: [{ id: "earth", type: "sphere", size: [1] }, { id: "moon", type: "sphere", size: [0.25], pos: [0, 0, 3] }], rig: [{ orbit: "moon", around: "@earth.center", axis: "y", speed: 0.5 }] });
  const m = byId(spec).moon.anim;
  assert.equal(m.type, "orbit"); assert.equal(m.radius, 3);
  // the engine's frame for axis y: u = (y x ...) — at t = 0 the moon must be where it was placed
  const ax = [0, 1, 0], ref = [1, 0, 0], u = [ref[1] * ax[2] - ref[2] * ax[1], ref[2] * ax[0] - ref[0] * ax[2], ref[0] * ax[1] - ref[1] * ax[0]];
  const w = [ax[1] * u[2] - ax[2] * u[1], ax[2] * u[0] - ax[0] * u[2], ax[0] * u[1] - ax[1] * u[0]];
  const at0 = [0, 1, 2].map((k) => m.center[k] + m.radius * (Math.cos(m.phase) * u[k] + Math.sin(m.phase) * w[k]));
  assert.ok(near(at0, [0, 0, 3]), JSON.stringify(at0));
});

test("rig follow: a meshing gear turns the other way at the teeth ratio; a chain of followers multiplies", () => {
  const spec = normalizeScene3D({ parts: [{ id: "drive", type: "gear", size: [1, 0.2, 20] }, { id: "idler", type: "gear", size: [0.5, 0.2, 10], pos: [1.5, 0, 0] }, { id: "out", type: "gear", size: [1, 0.2, 20], pos: [3, 0, 0] }], rig: [{ follow: "idler", of: "drive" }, { turn: "drive", axis: "z", speed: 1 }, { follow: "out", of: "idler" }] });
  const P = byId(spec);
  assert.equal(P.drive.anim.speed, 1);
  assert.equal(P.idler.anim.speed, -2);
  assert.equal(P.out.anim.speed, 1);
  assert.ok(near(P.idler.anim.pivot, [1.5, 0, 0]), "each gear turns on its own axle");
  assert.ok(near(P.idler.anim.axisVec, [0, 0, 1]));
});

test("rig pulse: a heart beats; unknown names are reported, never thrown", () => {
  const { spec, repairs } = normalizeScene3DReport({ parts: [{ id: "heart", type: "sphere", size: [1] }], rig: [{ pulse: "heart", kind: "beat" }, { turn: "nothing-here" }, { wiggle: "heart" }] });
  assert.equal(spec.parts[0].anim.type, "beat");
  assert.ok(repairs.some((r) => /nothing-here/.test(r.message)));
  assert.ok(repairs.some((r) => /joint kind/.test(r.message)));
});

test("rotor repair leaves a car's wheels alone: four wheels spinning on their own axles are not a fan", () => {
  const wheels = [[-1.5, 0.4, 0.8], [1.5, 0.4, 0.8], [-1.5, 0.4, -0.8], [1.5, 0.4, -0.8]].map((pos, i) => ({ id: `wheel-${i + 1}`, type: "cylinder", size: [0.4, 0.4, 0.25], axis: "z", pos, anim: { type: "spin", axis: "self", speed: 2 } }));
  const spec = normalizeScene3D({ parts: wheels });
  for (const p of spec.parts) { assert.equal(p.anim.pivot, undefined); assert.ok(near(p.anim.axisVec.map(Math.abs), [0, 0, 1])); }
});

test("rotors are built, not repaired: blades beside a spinning hub stay still until they are its children; then they turn with it", () => {
  const loose = normalizeScene3D({ parts: [{ id: "hub", type: "cylinder", size: [0.3, 0.3, 0.4], axis: "x", anim: { type: "spin", axis: "x", speed: 2 } }, ...blades()] });
  assert.ok(loose.parts.filter((q) => q.id.startsWith("blade")).every((p) => !p.anim), "touching a hub is not ownership");
  const owned = normalizeScene3D({ space: "world", parts: [{ id: "hub", type: "cylinder", size: [0.3, 0.3, 0.4], axis: "x", anim: { type: "spin", axis: "x", speed: 2 } }, ...blades({ parent: "hub" })] });
  for (const p of owned.parts.filter((q) => q.id.startsWith("blade"))) { assert.equal(p.anim?.type, "spin"); assert.ok(near(p.anim.pivot, [0, 0, 0])); assert.ok(near(p.anim.axisVec, [1, 0, 0])); assert.equal(p.anim.inherited, true); }
});

test("a rigged scene normalises to itself", () => {
  const once = normalizeScene3D({ space: "world", parts: [{ id: "hub", group: "fan", type: "cylinder", size: [0.3, 0.3, 0.4], axis: "x" }, ...blades({ parent: "hub" }), { id: "door", type: "box", size: [1, 2, 0.1], pos: [3, 1, 0] }], rig: [{ turn: "fan", axis: "x" }, { swing: "door", at: "@door.left", range: [0, 80] }] });
  const twice = normalizeScene3D(once);
  assert.deepEqual(twice.parts.map((p) => [p.id, p.anim]), once.parts.map((p) => [p.id, p.anim]));
});

test("motion never depends on names or on which parts happen to share a shape: identical rings stay as written", () => {
  let k = 0;
  const ring = (x, n, extra) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI; return { id: `q${++k}x`, type: "box", size: [0.06, 0.5, 0.18], pos: [x, 0.55 * Math.cos(a), 0.55 * Math.sin(a)], rot: [(a * 180) / Math.PI, 0, 0], ...extra }; });
  const parts = [...ring(0, 10, { anim: { type: "spin", axis: "x", speed: 3, pivot: [0, 0, 0] } }), ...ring(0.6, 12, { anim: { type: "spin", axis: "x", speed: 3, pivot: [0.6, 0, 0] } })];
  const spec = normalizeScene3D({ parts });
  for (const p of spec.parts) assert.ok(Math.abs(p.anim.pivot[0] - p.pos[0]) < 1e-3 && Math.hypot(p.anim.pivot[1], p.anim.pivot[2]) < 1e-3, `${p.id} turns about the pivot it was given`);
  const renamed = normalizeScene3D({ parts: parts.map((p, i) => ({ ...p, id: `blade-${i}` })) });
  assert.deepEqual(renamed.parts.map((p) => p.anim), spec.parts.map((p) => p.anim), "the same scene under other names moves the same way");
});

