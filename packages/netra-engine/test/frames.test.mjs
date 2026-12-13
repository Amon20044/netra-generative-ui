// Authoring frames and axes: children land on their parents whichever way the model wrote them, and every spin/swing axis passes
// through what turns. The generated fixtures are real DeepSeek V4.1 Flash replies to the production modeler prompt.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { normalizeScene3D, normalizeScene3DReport } from "../dist/index.js";
import { measureParts } from "../dist/three/anchors.js";
import { misfit, resolveAuthoredFrames } from "../dist/three/frames.js";

const byId = (s) => Object.fromEntries(s.parts.map((p) => [p.id, p]));
const close = (a, b, eps, msg) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= eps), `${msg}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
const FIX = new URL("./fixtures/generated/", import.meta.url);
const fixtures = readdirSync(FIX).filter((f) => f.endsWith(".json")).map((f) => [f.replace(/\.json$/, ""), JSON.parse(readFileSync(new URL(f, FIX), "utf8"))]);

const gapOf = (a, b) => Math.max(0, ...[0, 1, 2].map((k) => Math.max(b[0][k] - a[1][k], a[0][k] - b[1][k])));
/** Does the line o + t d pass through box b (grown by e)? (slab test) */
function lineHitsBox(o, d, b, e) {
  let t0 = -Infinity, t1 = Infinity;
  for (let k = 0; k < 3; k++) {
    const lo = b[0][k] - e, hi = b[1][k] + e;
    if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo || o[k] > hi) return false; continue; }
    let a = (lo - o[k]) / d[k], c = (hi - o[k]) / d[k];
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c);
  }
  return t0 <= t1;
}

test("generated scenes: no child floats free of everything, and every turning axis passes through its part or its hub", () => {
  for (const [name, raw] of fixtures) {
    const { spec } = normalizeScene3DReport(raw);
    assert.ok(spec?.parts?.length, `${name}: a scene`);
    const m = new Map(measureParts(spec.parts).map((x) => [x.id, x]));
    const all = [...m.values()];
    const lo = [0, 1, 2].map((k) => Math.min(...all.map((x) => x.bounds[0][k]))), hi = [0, 1, 2].map((k) => Math.max(...all.map((x) => x.bounds[1][k])));
    const diag = Math.hypot(...lo.map((v, k) => hi[k] - v));
    for (const p of spec.parts) {
      if (!p.parent || p.type === "arrow") continue;
      const a = m.get(p.id).bounds;
      const near = Math.min(...all.filter((q) => q.id !== p.id).map((q) => gapOf(a, q.bounds)));
      assert.ok(near <= 0.015 * diag, `${name}: "${p.id}" floats ${(near / diag * 100).toFixed(1)}% of the model away from everything`);
    }
    const turning = spec.parts.filter((p) => p.anim && (p.anim.type === "spin" || p.anim.type === "swing") && p.anim.pivot && p.anim.axisVec);
    const key = (p) => JSON.stringify([p.anim.pivot, p.anim.axisVec]);
    const hits = (p) => lineHitsBox(p.anim.pivot, p.anim.axisVec, m.get(p.id).bounds, 0.01 * diag);
    const hubs = new Set(turning.filter(hits).map(key));
    for (const p of turning) if (!p.anim.inherited) assert.ok(hits(p) || hubs.has(key(p)), `${name}: the ${p.anim.type} axis of "${p.id}" misses it and nothing on that axis turns with it`);
  }
});

test("frames: world numbers without \"space\" are measured as world; parent offsets as offsets; a stray offset in a world scene is read as one", () => {
  // the robot-arm case: every child written where it is, parents away from the origin, no "space" key
  const world = byId(normalizeScene3D({ parts: [
    { id: "base", type: "cylinder", size: [0.6, 0.72, 0.28], pos: [-1, 0.14, 0] },
    { id: "waist", type: "cylinder", size: [0.44, 0.5, 0.44], pos: [-1, 0.5, 0], parent: "base" },
    { id: "arm", type: "box", size: [0.3, 1.2, 0.3], pos: [-1, 1.32, 0], parent: "waist" },
    { id: "head", type: "sphere", size: [0.2], pos: [-1, 2.1, 0], parent: "arm" },
  ] }));
  close(world.waist.pos, [-1, 0.5, 0], 1e-4, "waist stays where it was written");
  close(world.arm.pos, [-1, 1.32, 0], 1e-4, "arm stays");
  close(world.head.pos, [-1, 2.1, 0], 1e-4, "head stays");
  // the same assembly as offsets
  const local = byId(normalizeScene3D({ parts: [
    { id: "base", type: "cylinder", size: [0.6, 0.72, 0.28], pos: [-1, 0.14, 0] },
    { id: "waist", type: "cylinder", size: [0.44, 0.5, 0.44], pos: [0, 0.36, 0], parent: "base" },
    { id: "arm", type: "box", size: [0.3, 1.2, 0.3], pos: [0, 0.82, 0], parent: "waist" },
  ] }));
  close(local.waist.pos, [-1, 0.5, 0], 1e-4, "offset waist");
  close(local.arm.pos, [-1, 1.32, 0], 1e-4, "offset arm");
  // mixed: a world scene with one child written as an offset from its parent (only that reading puts it on the parent)
  const mixed = normalizeScene3DReport({ parts: [
    { id: "base", type: "box", size: [2, 0.4, 2], pos: [4, 0.2, 0] },
    { id: "post", type: "box", size: [0.2, 2, 0.2], pos: [4, 1.4, 0], parent: "base" },
    { id: "beam", type: "box", size: [2, 0.2, 0.2], pos: [4.9, 2.5, 0], parent: "post" },
    { id: "lamp", type: "sphere", size: [0.15], pos: [0.9, -0.25, 0], parent: "beam" },
  ] });
  const mx = byId(mixed.spec);
  close(mx.post.pos, [4, 1.4, 0], 1e-4, "world post");
  close(mx.lamp.pos, [5.8, 2.25, 0], 1e-4, "the offset lamp hangs under the beam's end");
  assert.ok(mixed.repairs.some((r) => /lamp/.test(r.message) && /offset from the parent/.test(r.message)), JSON.stringify(mixed.repairs));
});

test("frames: a rotated parent's world-written children keep their place and orientation; re-normalising never converts twice", () => {
  const raw = { parts: [
    { id: "hub", type: "cylinder", size: [0.3, 0.3, 0.2], pos: [2, 1, 0], axis: "x" },
    { id: "blade", type: "box", size: [0.08, 1.2, 0.25], pos: [2, 1.75, 0], parent: "hub" },
    { id: "tip", type: "sphere", size: [0.06], pos: [2, 2.38, 0], parent: "blade" },
  ] };
  const s = normalizeScene3D(raw), by = byId(s);
  close(by.blade.pos, [2, 1.75, 0], 1e-4, "blade on the hub's rim");
  close(by.tip.pos, [2, 2.38, 0], 1e-4, "tip at the blade's end");
  assert.equal(JSON.stringify(normalizeScene3D(s)), JSON.stringify(s), "idempotent");
  assert.equal(JSON.stringify(normalizeScene3D({ ...s, space: "world" }).parts), JSON.stringify(s.parts), "a stored graph is never converted again");
});

test("misfit: apart is the gap, nested is 0, a shallow seat is 0, a deep sink is not", () => {
  const B = (lo, hi) => ({ lo, hi });
  const parent = B([0, 0, 0], [1, 1, 1]);
  assert.equal(misfit(B([0, 1.5, 0], [1, 2, 1]), parent), 0.5);
  assert.equal(misfit(B([0.2, 0.2, 0.2], [0.4, 0.4, 0.4]), parent), 0, "nested");
  assert.equal(misfit(B([0.4, 0.9, 0.4], [0.6, 1.3, 0.6]), parent), 0, "seated 0.1 of a 0.4 peg");
  assert.ok(misfit(B([0.4, 0.5, 0.4], [0.6, 1.3, 0.6]), parent) > 0.2, "sunk 0.5 of a 0.8 rod");
  const r = resolveAuthoredFrames([{ id: "a", type: "box", size: [1, 1, 1], pos: [0, 0, 0] }]);
  assert.equal(r.converted, 0);
});

test("rig: a wildcard turn over separate wheels spins each on its own axle; blades round a hub share the hub's axis", () => {
  const car = byId(normalizeScene3D({ parts: [
    { id: "body", type: "box", size: [4, 0.6, 1.6], pos: [0, 0.6, 0] },
    { id: "wheel-fl", type: "cylinder", size: [0.3, 0.3, 0.25], axis: "z", pos: [1.3, 0.3, 0.8] },
    { id: "wheel-fr", type: "cylinder", size: [0.3, 0.3, 0.25], axis: "z", pos: [1.3, 0.3, -0.8] },
    { id: "wheel-rl", type: "cylinder", size: [0.3, 0.3, 0.25], axis: "z", pos: [-1.3, 0.3, 0.8] },
    { id: "wheel-rr", type: "cylinder", size: [0.3, 0.3, 0.25], axis: "z", pos: [-1.3, 0.3, -0.8] },
  ], rig: [{ turn: "wheel-*", axis: "z", speed: 3 }] }));
  for (const id of ["wheel-fl", "wheel-fr", "wheel-rl", "wheel-rr"]) {
    const w = car[id];
    assert.equal(w.anim.type, "spin");
    // the pivot lies on the wheel's own axle line (x and y of its centre; z along the axle does not matter)
    close([w.anim.pivot[0], w.anim.pivot[1]], [w.pos[0], w.pos[1]], 1e-4, `${id} turns on its own axle`);
  }
  const fan = byId(normalizeScene3D({ parts: [
    { id: "hub", type: "cylinder", size: [0.15, 0.15, 0.1], pos: [0, 2, 0] },
    ...[0, 1, 2].map((k) => ({ id: `blade-${k}`, type: "box", size: [0.9, 0.02, 0.2], pos: [Math.cos(k * 2.0944) * 0.6, 2, Math.sin(k * 2.0944) * 0.6], rot: [0, -k * 120, 0] })),
  ], rig: [{ turn: "blade-*", axis: "y", speed: 2 }] }));
  for (const k of [0, 1, 2]) close([fan[`blade-${k}`].anim.pivot[0], fan[`blade-${k}`].anim.pivot[2]], [0, 0], 1e-3, `blade-${k} turns about the hub's axis`);
});
