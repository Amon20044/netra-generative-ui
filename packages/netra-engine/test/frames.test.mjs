// Authoring frames and axes: a child's numbers mean what the scene declares ("local", the default, or "space": "world"), and nothing
// is inferred from where parts happen to sit. The generated fixtures are real DeepSeek V4.1 Flash replies to the production modeler
// prompt: what does not fit the declared contract is measured and reported, never moved.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { normalizeScene3D, normalizeScene3DReport } from "../dist/index.js";
import { measureParts } from "../dist/three/anchors.js";
import { misfit } from "../dist/three/frames.js";
import { inspectScene } from "../dist/index.js";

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

test("generated scenes: read by the declared contract; a child that does not meet its parent is measured and reported, never moved", () => {
  for (const [name, raw] of fixtures) {
    const { spec } = normalizeScene3DReport(raw);
    assert.ok(spec?.parts?.length, `${name}: a scene`);
    const again = normalizeScene3DReport(raw).spec;
    assert.equal(JSON.stringify(again), JSON.stringify(spec), `${name}: deterministic`);
    const m = new Map(measureParts(spec.parts).map((x) => [x.id, x]));
    const all = [...m.values()];
    const lo = [0, 1, 2].map((k) => Math.min(...all.map((x) => x.bounds[0][k]))), hi = [0, 1, 2].map((k) => Math.max(...all.map((x) => x.bounds[1][k])));
    const diag = Math.hypot(...lo.map((v, k) => hi[k] - v));
    const flagged = new Set(inspectScene(spec).issues.filter((i) => i.rule === "disconnected" || i.rule === "floating-pieces" || i.rule === "detached-child").flatMap((i) => [i.id, ...(i.ids ?? [])]));
    for (const p of spec.parts) {
      if (!p.parent || p.type === "arrow") continue;
      const a = m.get(p.id).bounds;
      const near = Math.min(...all.filter((q) => q.id !== p.id).map((q) => gapOf(a, q.bounds)));
      if (near > 0.015 * diag) assert.ok(flagged.size > 0, `${name}: "${p.id}" floats ${(near / diag * 100).toFixed(1)}% away and the inspector says nothing`);
    }
    const turning = spec.parts.filter((p) => p.anim && (p.anim.type === "spin" || p.anim.type === "swing") && p.anim.pivot && p.anim.axisVec);
    const key = (p) => JSON.stringify([p.anim.pivot, p.anim.axisVec]);
    const hits = (p) => lineHitsBox(p.anim.pivot, p.anim.axisVec, m.get(p.id).bounds, 0.01 * diag);
    const hubs = new Set(turning.filter(hits).map(key));
    for (const p of turning) if (!p.anim.inherited) assert.ok(hits(p) || hubs.has(key(p)), `${name}: the ${p.anim.type} axis of "${p.id}" misses it and nothing on that axis turns with it`);
  }
  const crane = Object.fromEntries(fixtures).crane;
  const asLocal = normalizeScene3DReport(crane).spec, asWorld = normalizeScene3DReport({ ...crane, space: "world" }).spec;
  const gaps = (sp) => inspectScene(sp).issues.filter((i) => i.rule === "disconnected" || i.rule === "detached-child");
  assert.ok(gaps(asLocal).some((i) => /declare "space": "world"/.test(i.message) || i.rule === "disconnected"), "the crane was written in scene numbers without saying so: read as offsets, the gap is reported");
  assert.deepEqual(gaps(asWorld), [], "declared, it is whole");
});

test("frames: numbers mean what the scene declares; an undeclared scene is local even when its numbers look like scene coordinates", () => {
  const parts = (waist, arm, head) => [
    { id: "base", type: "cylinder", size: [0.6, 0.72, 0.28], pos: [-1, 0.14, 0] },
    { id: "waist", type: "cylinder", size: [0.44, 0.5, 0.44], pos: waist, parent: "base" },
    { id: "arm", type: "box", size: [0.3, 1.2, 0.3], pos: arm, parent: "waist" },
    { id: "head", type: "sphere", size: [0.2], pos: head, parent: "arm" },
  ];
  const world = byId(normalizeScene3D({ space: "world", parts: parts([-1, 0.5, 0], [-1, 1.32, 0], [-1, 2.1, 0]) }));
  close(world.waist.pos, [-1, 0.5, 0], 1e-4, "world: waist where it was written");
  close(world.head.pos, [-1, 2.1, 0], 1e-4, "world: head where it was written");
  const local = byId(normalizeScene3D({ parts: parts([0, 0.36, 0], [0, 0.82, 0], [0, 0.78, 0]) }));
  close(local.waist.pos, [-1, 0.5, 0], 1e-4, "local: offsets compose");
  close(local.head.pos, [-1, 2.1, 0], 1e-4, "local: the same assembly");
  const undeclared = byId(normalizeScene3D({ parts: parts([-1, 0.5, 0], [-1, 1.32, 0], [-1, 2.1, 0]) }));
  close(undeclared.waist.pos, [-2, 0.64, 0], 1e-4, "no declaration: offsets, exactly as three.js would place them");
  const mixed = normalizeScene3DReport({ space: "world", parts: [
    { id: "base", type: "box", size: [2, 0.4, 2], pos: [4, 0.2, 0] },
    { id: "beam", type: "box", size: [2, 0.2, 0.2], pos: [4.9, 2.5, 0], parent: "base" },
    { id: "lamp", type: "sphere", size: [0.15], pos: [0.9, -0.25, 0], parent: "beam" },
  ] });
  close(byId(mixed.spec).lamp.pos, [0.9, -0.25, 0], 1e-4, "one stray offset in a world scene is read as world, like everything else");
  assert.deepEqual(mixed.repairs, [], "nothing to report: it is valid, and the inspector measures where it ended up");
});

test("frames: a rotated parent's world-written children keep their place and orientation; re-normalising never converts twice", () => {
  const raw = { space: "world", parts: [
    { id: "hub", type: "cylinder", size: [0.3, 0.3, 0.2], pos: [2, 1, 0], axis: "x" },
    { id: "blade", type: "box", size: [0.08, 1.2, 0.25], pos: [2, 1.75, 0], parent: "hub" },
    { id: "tip", type: "sphere", size: [0.06], pos: [2, 2.38, 0], parent: "blade" },
  ] };
  const s = normalizeScene3D(raw), by = byId(s);
  close(by.blade.pos, [2, 1.75, 0], 1e-4, "blade on the hub's rim");
  close(by.tip.pos, [2, 2.38, 0], 1e-4, "tip at the blade's end");
  assert.ok(!by.blade.quat || Math.abs(Math.abs(by.blade.quat[3]) - 1) < 1e-4, "a world-written child with no rotation stays upright, whatever its parent's turn");
  assert.equal(JSON.stringify(normalizeScene3D(s)), JSON.stringify(s), "idempotent");
  assert.equal(JSON.stringify(normalizeScene3D({ ...s, space: "world" }).parts), JSON.stringify(s.parts), "a stored graph is never converted again");
  assert.equal(s.graph.world, true, "ops added later keep the scene's world frame");
  close(s.graph.parts.find((p) => p.id === "tip").pos, [0, 0.63, 0], 1e-4, "the stored graph holds one convention: parent-local");
});

test("misfit: apart is the gap, nested is 0, a shallow seat is 0, a deep sink is not", () => {
  const B = (lo, hi) => ({ lo, hi });
  const parent = B([0, 0, 0], [1, 1, 1]);
  assert.equal(misfit(B([0, 1.5, 0], [1, 2, 1]), parent), 0.5);
  assert.equal(misfit(B([0.2, 0.2, 0.2], [0.4, 0.4, 0.4]), parent), 0, "nested");
  assert.equal(misfit(B([0.4, 0.9, 0.4], [0.6, 1.3, 0.6]), parent), 0, "seated 0.1 of a 0.4 peg");
  assert.ok(misfit(B([0.4, 0.5, 0.4], [0.6, 1.3, 0.6]), parent) > 0.2, "sunk 0.5 of a 0.8 rod");
});

test("rig: a wildcard turn spins each target on its own axle; blades round a hub share its axis when the rig says where (\"at\")", () => {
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
  ], rig: [{ turn: "blade-*", axis: "y", at: "@hub.center", speed: 2 }] }));
  for (const k of [0, 1, 2]) close([fan[`blade-${k}`].anim.pivot[0], fan[`blade-${k}`].anim.pivot[2]], [0, 0], 1e-3, `blade-${k} turns about the hub's axis`);
});
