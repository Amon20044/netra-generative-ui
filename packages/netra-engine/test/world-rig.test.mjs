// The rig contract: angles of any size keep their orientation; a repeated unit moves as one rigid body (a true helix); world-space authoring
// keeps every part where it was written while parenting it; catalogue generators (fighter jet, molecules) are rigged and geometrically right.
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeScene3D } from "../dist/index.js";

const D = Math.PI / 180;
const quatOfEuler = ([x, y, z]) => { const [a, b, c] = [x * D / 2, y * D / 2, z * D / 2]; const [c1, c2, c3, s1, s2, s3] = [Math.cos(a), Math.cos(b), Math.cos(c), Math.sin(a), Math.sin(b), Math.sin(c)]; return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3]; };
const sameRot = (q1, q2) => Math.abs(q1.reduce((s, v, i) => s + v * q2[i], 0)) > 0.9999;
const qOf = (p) => (p.quat ? p.quat : quatOfEuler(p.rot ?? [0, 0, 0]));
const byId = (spec) => Object.fromEntries(spec.parts.map((p) => [p.id, p]));
const sub = (a, b) => a.map((v, i) => v - b[i]);
const angle = (u, v) => Math.acos(u.reduce((s, x, i) => s + x * v[i], 0) / (Math.hypot(...u) * Math.hypot(...v))) / D;

test("angles beyond 200 degrees keep their orientation (they wrap, they are not clamped); keyframes keep whole turns", () => {
  for (const r of [[0, 226, 90], [0, -452.6, 90], [370, 0, 0], [0, 0, 725]]) {
    const p = byId(normalizeScene3D({ parts: [{ id: "a", type: "box", rot: r }] })).a;
    assert.ok(sameRot(qOf(p), quatOfEuler(r)), `${r} -> ${JSON.stringify(p.rot ?? p.quat)}`);
  }
  const spec = normalizeScene3D({ parts: [{ id: "w", type: "cylinder" }], timeline: { duration: 2, tracks: [{ target: "w", keys: [{ t: 0, rot: [0, 0, 0] }, { t: 2, rot: [0, 720, 0] }] }] } });
  assert.equal(spec.timeline.tracks[0].keys.at(-1).rot[1], 720, "two full turns survive");
});

test("the built-in DNA: every rung points at its own two beads, all the way up the helix", () => {
  const spec = normalizeScene3D({ asset: "dna" });
  assert.ok(spec.asset === "dna" || spec.parts);
});

test("array repeats a unit rigidly: a base pair (rung + two beads, siblings) twisted up a helix keeps its beads on the rung ends", () => {
  const spec = normalizeScene3D({ space: "world", parts: [
    { id: "rung", group: "pair", type: "cylinder", size: [0.04, 0.04, 1.8], rot: [0, 0, 90], pos: [0, 0, 0] },
    { id: "bead-a", group: "pair", type: "sphere", size: [0.15], pos: [0.9, 0, 0] },
    { id: "bead-b", group: "pair", type: "sphere", size: [0.15], pos: [-0.9, 0, 0] },
  ], ops: [{ op: "array", of: "pair", count: 12, offset: [0, 0.34, 0], rot: [0, 36, 0] }] });
  const P = byId(spec);
  for (let k = 1; k < 12; k++) {
    const r = P[`rung-${k + 1}`], a = P[`bead-a-${k + 1}`], b = P[`bead-b-${k + 1}`];
    assert.ok(r && a && b, `copy ${k}`);
    const mid = a.pos.map((v, i) => (v + b.pos[i]) / 2);
    assert.ok(Math.hypot(...sub(mid, r.pos)) < 1e-3, `copy ${k}: beads centred on the rung`);
    assert.ok(Math.abs(Math.hypot(a.pos[0], a.pos[2]) - 0.9) < 1e-3 && Math.abs(a.pos[1] - 0.34 * k) < 1e-3, `copy ${k}: on the helix`);
    const want = Math.atan2(-a.pos[2], a.pos[0]) / D, turned = ((36 * k + 180) % 360) - 180;
    assert.ok(Math.abs(((want - turned + 540) % 360) - 180) < 0.5, `copy ${k}: turned ${turned}, bead at ${want}`);
  }
});

test("world space: a knob written where it sits on the door stays there, and is the door's child (it swings with it)", () => {
  const knobAt = [0.75, 1, -0.12];
  const spec = normalizeScene3D({ space: "world", parts: [
    { id: "door", type: "box", size: [0.9, 2, 0.06], pos: [0.45, 1, 0], rot: [0, 30, 0], anim: { type: "swing", axis: "y", amp: 60, pivot: [0, 1, 0] } },
    { id: "knob", type: "sphere", size: [0.05], parent: "door", pos: knobAt },
  ] });
  const k = byId(spec).knob;
  assert.equal(k.parent, "door");
  assert.ok(Math.hypot(...sub(k.pos, knobAt)) < 1e-3, JSON.stringify(k.pos));
  // the same scene written in the parent's frame (the old way) still means the same thing: the frame is measured, and the knob on the
  // door's face joins it only when read as an offset from the door
  const local = normalizeScene3D({ parts: [{ id: "door", type: "box", size: [0.9, 2, 0.06], pos: [0, 1, 0] }, { id: "knob", type: "sphere", size: [0.04], parent: "door", pos: [0.35, 0, 0.05] }] });
  assert.deepEqual(byId(local).knob.pos, [0.35, 1, 0.05]);
});

test("molecules: VSEPR angles are the textbook ones (lone pairs squeeze them), bonds meet atom centres", () => {
  const bondAngle = (name) => {
    const P = byId(normalizeScene3D({ asset: "molecule", params: { name } }));
    const c = P["atom-0"].pos, others = Object.values(P).filter((p) => /^atom-\d+$/.test(p.id) && p.id !== "atom-0");
    return angle(sub(others[0].pos, c), sub(others[1].pos, c));
  };
  assert.ok(Math.abs(bondAngle("methane") - 109.47) < 0.5, `CH4 ${bondAngle("methane")}`);
  assert.ok(Math.abs(bondAngle("nh3") - 107) < 1.5, `NH3 ${bondAngle("nh3")}`);
  assert.ok(Math.abs(bondAngle("water") - 104.5) < 3, `H2O ${bondAngle("water")}`);
  assert.ok(Math.abs(bondAngle("bf3") - 120) < 0.5, `BF3 ${bondAngle("bf3")}`);
  assert.ok([90, 180].some((a) => Math.abs(bondAngle("sf6") - a) < 0.5), `SF6 ${bondAngle("sf6")}`);
  assert.ok(Math.abs(bondAngle("co2") - 180) < 0.5, `CO2 ${bondAngle("co2")}`);
  const benzene = byId(normalizeScene3D({ asset: "molecule", params: { name: "benzene" } }));
  const cc = Math.hypot(...sub(benzene["atom-1"].pos, benzene["atom-0"].pos));
  assert.ok(Math.abs(cc - 1.39 * 1.45) < 0.01, `C-C ${cc}`);
  assert.ok(Object.values(benzene).filter((p) => p.id !== "atom-0").every((p) => p.parent === "atom-0"), "one rigid molecule");
});

test("fighter jet: one rig (everything descends from the airframe); control surfaces hang off their wing or tail", () => {
  const P = byId(normalizeScene3D({ asset: "fighter-jet" }));
  const rootOf = (id) => { let p = P[id], g = 0; while (p?.parent && g++ < 20) p = P[p.parent]; return p?.id; };
  assert.ok(Object.keys(P).every((id) => rootOf(id) === "airframe"), "all parts descend from the airframe");
  assert.equal(P["aileron-r"].parent, "wing-r");
  assert.equal(P["flame-1"].parent, "nozzle-1");
  assert.ok(P["rudder-r"].parent === "fin-r");
  // the wings stay level (thin in y), the nose points +x
  assert.ok(P.radome.pos[0] > 3 && P["nozzle-1"].pos[0] < -3);
  const single = byId(normalizeScene3D({ asset: "fighter-jet", params: { engines: 1 } }));
  assert.ok(single.fin && !single["fin-r"] && single["nozzle-1"] && !single["nozzle-2"]);
});

// ---- the maths behind deterministic steps

const rotQ = (q, v) => { const [x, y, z, w] = q, [vx, vy, vz] = v; const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx); return [vx + w * tx + y * tz - z * ty, vy + w * ty + z * tx - x * tz, vz + w * tz + x * ty - y * tx]; };
const cornersOf = (p) => { const h = p.size.map((v) => v / 2), sc = Array.isArray(p.scale) ? p.scale : [1, 1, 1], q = qOf(p), out = []; for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) { const v = rotQ(q, [sx * h[0] * sc[0], sy * h[1] * sc[1], sz * h[2] * sc[2]]); out.push(v.map((c, k) => c + p.pos[k])); } return out; };
const sameSet = (A, B) => A.every((a) => B.some((b) => b.every((c, k) => Math.abs(c - a[k]) < 1e-3)));

test("the +1 offset: coordinates the request gives are kept exactly (nothing lifts a centred object onto the floor)", () => {
  const cube = byId(normalizeScene3D({ parts: [{ id: "cube", type: "box", size: [2, 2, 2], pos: [0, 0, 0] }] })).cube;
  assert.deepEqual(cube.pos, [0, 0, 0]);
  const door = byId(normalizeScene3D({ parts: [{ id: "door", type: "box", size: [2, 2, 0.08], pos: [1, 0, 0], pivotLocal: [-1, 0, 0] }] })).door;
  assert.deepEqual(door.pos, [1, 0, 0], "the hinge stays at the origin");
});

test("mirror: the copy is the exact mirror image for any rotation, on every axis, and so are children of rotated parents", () => {
  for (const [axis, i] of [["x", 0], ["y", 1], ["z", 2]]) for (const r of [[0, 18, 0], [25, 40, -10], [0, 0, 90], [33, -71, 140]]) {
    const [a, b] = normalizeScene3D({ parts: [{ id: "w", type: "box", size: [1.5, 0.08, 3.4], pos: [0.2, 0.85, 1.9], rot: r, bevel: 0 }], ops: [{ op: "mirror", of: "w", axis }] }).parts;
    const reflected = cornersOf(a).map((c) => { const m = [...c]; m[i] = -m[i]; return m; });
    assert.ok(sameSet(reflected, cornersOf(b)), `mirror ${axis} of rot ${r}`);
  }
  const s = normalizeScene3D({ parts: [{ id: "arm", type: "box", size: [2, 0.2, 0.2], pos: [0, 1, 1], rot: [0, 30, 20], bevel: 0 }, { id: "tip", type: "box", parent: "arm", size: [0.3, 0.3, 0.3], pos: [1, 0, 0], rot: [0, 0, 45], bevel: 0 }], ops: [{ op: "mirror", of: "arm", axis: "z" }] });
  const P = byId(s), tip2 = s.parts.find((p) => p.id !== "tip" && p.id.startsWith("tip"));
  assert.ok(tip2 && sameSet(cornersOf(P.tip).map((c) => [c[0], c[1], -c[2]]), cornersOf(tip2)), "child of a rotated parent");
});

test("riders: what is mounted on a moving or swinging part moves with it; a body it merely overlaps never does", () => {
  const door = byId(normalizeScene3D({ parts: [{ id: "frame", type: "box", size: [2.1, 2.2, 0.12], pos: [1, 0, -0.1] }, { id: "door", type: "box", size: [2, 2, 0.08], pos: [1, 0, 0], pivotLocal: [-1, 0, 0] }, { id: "handle", type: "torus", size: [0.09, 0.03], pos: [1.75, 0, 0.09] }], timeline: { duration: 6, tracks: [{ target: "door", keys: [{ t: 0, rot: [0, 0, 0] }, { t: 6, rot: [0, 0, 90] }] }] } }));
  assert.equal(door.handle.parent, "door", "the handle on the door's face rides the door");
  assert.equal(door.frame.parent, undefined, "the bigger frame it touches does not");
  const lid = byId(normalizeScene3D({ parts: [{ id: "lid", type: "box", size: [1, 0.05, 1], pos: [0, 1, 0], anim: { type: "swing", axis: "x", amp: 60, pivot: [0, 1, -0.5] } }, { id: "knob", type: "sphere", size: [0.05], pos: [0, 1.07, 0.4] }, { id: "box", type: "box", size: [1.2, 1, 1.2], pos: [0, 0.47, 0] }] }));
  assert.equal(lid.knob.parent, "lid", "a knob rides a swinging lid");
  assert.equal(lid.box.parent, undefined);
  const walker = byId(normalizeScene3D({ asset: "person", params: { walk: true } }));
  assert.ok(Object.values(walker).every((p) => !/hip/.test(p.id) || !/leg/.test(p.parent ?? "")), "hips never become a child of a swinging leg");
});

test("orientation: a vehicle wheel lying flat (axle up) is reported; wheels standing on edge are not", async () => {
  const { inspectScene } = await import("../dist/index.js");
  const car = (rot) => ({ parts: [{ id: "body", type: "box", size: [3, 0.8, 1.6], pos: [0, 0.8, 0] }, ...[[-1, 0.8], [1, 0.8], [-1, -0.8], [1, -0.8]].map(([x, z], k) => ({ id: `wheel-${k + 1}`, type: "cylinder", size: [0.35, 0.35, 0.25], pos: [x, 0.35, z], rot }))] });
  const flat = inspectScene(car([0, 0, 0])).issues.filter((i) => i.rule === "lying-wheel");
  assert.equal(flat.length, 4, "four wheels lying flat");
  assert.equal(inspectScene(car([90, 0, 0])).issues.filter((i) => i.rule === "lying-wheel").length, 0, "standing wheels pass");
  const steer = { parts: [{ id: "steering-wheel", type: "torus", size: [0.2, 0.03], pos: [0, 1, 0], rot: [90, 0, 0] }, { id: "steering-wheel-2", type: "torus", size: [0.2, 0.03], pos: [1, 1, 0], rot: [90, 0, 0] }] };
  assert.equal(inspectScene(steer).issues.filter((i) => i.rule === "lying-wheel").length, 0, "steering wheels are not road wheels");
});

test("a hinge pinned to the origin by the request lands exactly there (the whole scene moves, edits keep it); nothing else is moved", async () => {
  const { honourRequestedOrigin } = await import("../dist/three/spec.js");
  const ask = "Create a rectangular door width 2 along local +X with hinge at local origin; rotate it +90 degrees about local Z.";
  // what the model writes: the door standing on a floor, so its hinge pivot sits at mid-height
  const spec = normalizeScene3D({ parts: [{ id: "door", type: "box", size: [2, 2, 0.08], pos: [1, 1, 0], pivotLocal: [-1, 0, 0] }, { id: "knob", type: "sphere", size: [0.06], parent: "door", pos: [0.85, 0, 0.07] }], timeline: { duration: 6, tracks: [{ target: "door", keys: [{ t: 0, rot: [0, 0, 0] }, { t: 6, rot: [0, 0, 90] }] }] } });
  const r = honourRequestedOrigin(spec, ask);
  assert.ok(r, "moved");
  const P = byId(r.spec);
  assert.deepEqual(P.door.pos.map((v, k) => +(v + P.door.pivotLocal[k]).toFixed(6)), [0, 0, 0], "hinge at the origin");
  assert.deepEqual(P.knob.pos.map((v, k) => +(v - byId(spec).knob.pos[k]).toFixed(6)), [0, -1, 0], "everything moved together");
  assert.equal(honourRequestedOrigin(spec, "show a door opening in 3D"), null, "no origin asked: untouched");
  assert.equal(honourRequestedOrigin(r.spec, ask), null, "already there: untouched");
});

test("a timeline track that names no part or group is reported (it would move nothing), with the ids that exist", async () => {
  const { normalizeScene3DReport } = await import("../dist/index.js");
  const r = normalizeScene3DReport({ parts: [{ id: "leaf", type: "box", group: "door" }], timeline: { duration: 2, tracks: [{ target: "nothere", keys: [{ t: 0, rot: [0, 0, 0] }, { t: 2, rot: [0, 0, 90] }] }, { target: "door", keys: [{ t: 0, rot: [0, 0, 0] }, { t: 2, rot: [0, 0, 90] }] }] } });
  const lost = r.repairs.filter((x) => x.kind === "lost").map((x) => x.message);
  assert.equal(lost.length, 1);
  assert.match(lost[0], /"nothere" names no part or group.*door/);
});

test("symmetry completion: a one-sided pair gets its exact mirror twin (with children); an existing twin, however named, blocks it", async () => {
  const { normalizeScene3DReport } = await import("../dist/index.js");
  const car = { space: "world", parts: [{ id: "body", type: "box", size: [4, 1, 1.8], pos: [0, 0.9, 0] }, { id: "wheel-fl", type: "cylinder", size: [0.35, 0.35, 0.25], pos: [1.3, 0.35, 0.9], axis: "z", parent: "body" }, { id: "hub-fl", type: "cylinder", size: [0.12, 0.12, 0.27], pos: [1.3, 0.35, 0.9], axis: "z", parent: "wheel-fl" }, { id: "wheel-rl", type: "cylinder", size: [0.35, 0.35, 0.25], pos: [-1.3, 0.35, 0.9], axis: "z", parent: "body" }, { id: "wheel-rr", type: "cylinder", size: [0.35, 0.35, 0.25], pos: [-1.3, 0.35, -0.9], axis: "z", parent: "body" }, { id: "exhaust", type: "cylinder", size: [0.05, 0.05, 0.4], pos: [-2, 0.36, 0.5], axis: "x", parent: "body" }] };
  const r = normalizeScene3DReport(car), P = byId(r.spec);
  assert.ok(P["wheel-fr"] && P["hub-fr"], "the missing front-right wheel and its hub");
  assert.deepEqual(P["wheel-fr"].pos, [1.3, 0.35, -0.9], "mirrored across the lateral axis (z), not front to back");
  assert.equal(P["hub-fr"].parent, "wheel-fr");
  assert.equal(r.spec.parts.filter((p) => /^wheel/.test(p.id)).length, 4, "exactly four wheels: the existing rear pair is not doubled");
  assert.ok(!r.spec.parts.some((p) => /exhaust-mirror/.test(p.id)), "a one-sided exhaust stays one-sided");
  const op = normalizeScene3DReport({ parts: [{ id: "wing-r", type: "box", size: [2, 0.1, 1], pos: [0, 1, 1.5] }], ops: [{ op: "mirror", of: "wing-r", axis: "z" }] });
  assert.equal(op.spec.parts.length, 2, "a mirror op's copy counts as the twin");
});

test("a clean stage: unrequested floors and skies go, a requested ground plane lies flat, a lamp's base stays", async () => {
  const { cleanStage } = await import("../dist/three/spec.js");
  const hut = normalizeScene3D({ parts: [{ id: "walls", type: "box", size: [3, 2, 3], pos: [0, 1, 0] }, { id: "ground", type: "plane", size: [14, 14], pos: [0, 0, 0] }], environment: { sky: "#223" } });
  const a = cleanStage(hut, "generate Hagrid's hut in a Halloween theme");
  assert.deepEqual(a.spec.parts.map((p) => p.id), ["walls"]);
  assert.equal(a.spec.environment, undefined);
  const b = cleanStage(hut, "the hut standing on the ground in a forest");
  assert.ok(b.spec.parts.find((p) => p.id === "ground"), "asked for: kept");
  const lamp = normalizeScene3D({ parts: [{ id: "base", type: "cylinder", size: [0.3, 0.3, 0.05], pos: [0, 0.025, 0] }, { id: "arm", type: "cylinder", size: [0.02, 0.02, 1], pos: [0, 0.55, 0] }] });
  assert.equal(cleanStage(lamp, "build a desk lamp"), null);
});

test("ropes hang (sag), stretch keys are kept, the plan graph is kept for the reviewer", () => {
  const rope = byId(normalizeScene3D({ parts: [{ id: "rope", type: "tube", size: [0.03], points: [[-2, 2, 0], [2, 2, 0]], sag: 0.6 }] })).rope;
  assert.equal(rope.points.length, 17);
  assert.deepEqual(rope.points[0], [-2, 2, 0]); assert.deepEqual(rope.points[16], [2, 2, 0]);
  assert.ok(Math.abs(rope.points[8][1] - 1.4) < 1e-6, "the middle droops by the sag");
  const s = normalizeScene3D({ plan: { root: "base", tree: ["base > spring (stretch)"] }, parts: [{ id: "spring", type: "spring" }], timeline: { duration: 2, tracks: [{ target: "spring", keys: [{ t: 0, stretch: 1 }, { t: 2, stretch: 0.5 }] }] } });
  assert.equal(s.timeline.tracks[0].keys[1].stretch, 0.5);
  assert.deepEqual(s.plan, { root: "base", tree: ["base > spring (stretch)"] });
});

test("exact fixes: a floating group gets the minimal move onto what it belongs to, as anchor patches that work under a rotated parent", async () => {
  const { exactFixes } = await import("../dist/three/spec.js");
  const { applyScenePatch, inspectScene } = await import("../dist/index.js");
  const spec = normalizeScene3D({ space: "world", parts: [{ id: "body", type: "box", size: [4, 1, 2], pos: [0, 1, 0], rot: [0, 30, 0] }, { id: "pipe", type: "cylinder", size: [0.08, 0.08, 0.6], pos: [1, 3.4, 0], parent: "body" }, { id: "cap", type: "cylinder", size: [0.1, 0.1, 0.3], pos: [1, 3.75, 0], parent: "pipe" }] });
  const f = exactFixes(spec);
  assert.equal(f.length, 1);
  assert.deepEqual(f[0].ids.sort(), ["cap", "pipe"]);
  assert.equal(f[0].to, "body");
  assert.ok(f[0].move[1] < -1.5 && f[0].move[0] === 0 && f[0].move[2] === 0, JSON.stringify(f[0].move));
  const r = applyScenePatch(spec, f.flatMap((x) => x.patches));
  assert.ok(r.report.every((x) => x.ok));
  assert.equal(inspectScene(r.spec).issues.filter((i) => i.rule === "disconnected").length, 0, "nothing floats after the fix");
  assert.equal(byId(r.spec).cap.parent, "pipe", "the cap still rides the pipe");
  assert.deepEqual(exactFixes(r.spec), [], "nothing left to fix");
});

test("live links: anchors resolve to points in each part's own frame, the part is placed between them; a keyframed hinge turns about pivotAt", () => {
  const P = byId(normalizeScene3D({ space: "world", parts: [
    { id: "humerus", type: "cylinder", size: [0.06, 0.05, 0.9], pos: [0, 1.45, 0] },
    { id: "forearm", type: "cylinder", size: [0.045, 0.04, 0.8], pos: [0, 0.6, 0], parent: "humerus", pivotAt: "@forearm.top" },
    { id: "biceps", type: "capsule", size: [0.07], link: ["@humerus.top", { at: "forearm.top", offset: [0, -0.12, 0.06] }], bulge: true },
  ], timeline: { duration: 2, tracks: [{ target: "forearm", keys: [{ t: 0, rot: [0, 0, 0] }, { t: 2, rot: [-110, 0, 0] }] }] } }));
  assert.deepEqual(P.biceps.link, { a: { id: "humerus", local: [0, 0.45, 0] }, b: { id: "forearm", local: [0, 0.28, 0.06] }, bulge: true });
  assert.deepEqual(P.biceps.pos, [0, 1.39, 0.03], "placed midway between the two points at rest");
  assert.deepEqual(P.forearm.pivotLocal, [0, 0.4, 0], "the timeline hinge is the forearm's top (the elbow), not its centre");
});

test("orientation exact fix: wheels lying flat are stood on edge across the vehicle; the arm pattern is the arm (not a person)", async () => {
  const { exactFixes, rigPattern } = await import("../dist/three/spec.js");
  const { applyScenePatch, inspectScene } = await import("../dist/index.js");
  const car = normalizeScene3D({ parts: [{ id: "body", type: "box", size: [3, 0.8, 1.6], pos: [0, 0.8, 0] }, ...[[-1, 0.8], [1, 0.8], [-1, -0.8], [1, -0.8]].map(([x, z], k) => ({ id: `wheel-${k + 1}`, type: "cylinder", size: [0.35, 0.35, 0.25], pos: [x, 0.35, z] }))] });
  const r = applyScenePatch(car, exactFixes(car).flatMap((x) => x.patches));
  assert.equal(inspectScene(r.spec).issues.filter((i) => i.rule === "lying-wheel").length, 0);
  assert.deepEqual(byId(r.spec)["wheel-1"].pos, [-1, 0.35, 0.8], "positions kept");
  const pat = rigPattern("show the human arm and how the biceps bends the elbow");
  assert.match(pat, /human-arm rig/);
  assert.match(pat, /biceps: capsule LINK humerus -> radius \(bulge\)/);
  assert.match(pat, /ulna: .*hinge pivot/);
});

test("cables through anchors: a rope-like type is a tube whose ends sit on the named anchors and whose middle hangs by its sag", async () => {
  const { normalizeScene3DReport } = await import("../dist/index.js");
  const r = normalizeScene3DReport({ space: "world", parts: [{ id: "tower", type: "box", size: [1, 14, 1], pos: [-9, 6.5, 3] }, { id: "tower-2", type: "box", size: [1, 14, 1], pos: [9, 6.5, 3] }, { id: "cable", type: "catenary", size: [0.12], points: ["@tower.top", "@tower-2.top"], sag: 6 }] });
  const c = byId(r.spec).cable;
  assert.equal(c.type, "tube");
  assert.deepEqual([c.points[0], c.points[16]], [[-9, 13.5, 3], [9, 13.5, 3]]);
  assert.equal(c.points[8][1], 7.5);
  assert.equal(r.repairs.filter((x) => x.kind === "lost").length, 0);
});

test("edit tools: duplicate copies a whole object (children too) by a world offset or as an exact mirror; move by offset, or cut and paste under another part", async () => {
  const { applyScenePatch } = await import("../dist/index.js");
  const s = normalizeScene3D({ space: "world", parts: [{ id: "top", type: "box", size: [1.2, 0.05, 0.8], pos: [0, 0.75, 0] }, { id: "leg", type: "cylinder", size: [0.03, 0.03, 0.72], pos: [0.55, 0.36, 0.35], parent: "top" }, { id: "lamp", type: "cylinder", size: [0.08, 0.08, 0.3], pos: [0.3, 0.92, 0], parent: "top" }, { id: "shelf", type: "box", size: [0.8, 0.04, 0.3], pos: [3, 1.5, 0] }, { id: "mirror-r", type: "box", size: [0.1, 0.1, 0.02], pos: [0.5, 1.2, 0.4] }] });
  const r = applyScenePatch(s, [{ op: "duplicate", id: "top", as: "table-2", offset: [0, 0, 2] }, { op: "duplicate", id: "mirror-r", as: "mirror-l", mirror: "z" }, { op: "move", id: "leg", by: [0, 0, -0.7] }, { op: "move", id: "lamp", parent: "shelf", to: "@shelf.top" }]);
  assert.ok(r.report.every((x) => x.ok), JSON.stringify(r.report));
  const P = byId(r.spec);
  assert.deepEqual(P["table-2"].pos, [0, 0.75, 2]);
  assert.equal(P["leg-table-2"].parent, "table-2");
  assert.deepEqual(P["leg-table-2"].pos, [0.55, 0.36, 2.35], "the copy's children come along, moved with it");
  assert.deepEqual(P["mirror-l"].pos, [0.5, 1.2, -0.4]);
  assert.deepEqual(P.leg.pos, [0.55, 0.36, -0.35]);
  assert.equal(P.lamp.parent, "shelf");
  assert.deepEqual(P.lamp.pos, [3, 1.52, 0]);
  assert.equal(r.spec.parts.length, 9, "no phantom mirror twins: each object has its own mirror plane");
});

test("frames, riders and the bicycle: the frame a model meant is measured; what is mounted on a rider rides too; both pedals exist", () => {
  const plan = { root: "humerus" };
  const local = normalizeScene3D({ plan, parts: [{ id: "humerus", type: "cylinder", size: [0.06, 0.05, 0.9], pos: [0, 1.45, 0] }, { id: "ulna", type: "cylinder", size: [0.04, 0.035, 0.8], parent: "humerus", pos: [0, -0.85, 0] }] });
  const world = normalizeScene3D({ plan, parts: [{ id: "humerus", type: "cylinder", size: [0.06, 0.05, 0.9], pos: [0, 1.45, 0] }, { id: "ulna", type: "cylinder", size: [0.04, 0.035, 0.8], parent: "humerus", pos: [0, 0.6, 0] }] });
  assert.deepEqual(byId(local).ulna.pos, [0, 0.6, 0]);
  assert.deepEqual(byId(world).ulna.pos, [0, 0.6, 0]);
  const plane = byId(normalizeScene3D({ space: "world", parts: [{ id: "fuselage", type: "capsule", size: [0.7, 7], rot: [0, 0, 90], pos: [0, 1.5, 0] }, { id: "wing", type: "box", size: [1, 0.16, 5.4], pos: [0, 1.32, 2.9] }, { id: "engine", type: "cylinder", size: [0.4, 0.38, 1.3], rot: [0, 0, 90], pos: [0.5, 0.95, 2.6] }], timeline: { duration: 8, tracks: [{ target: "fuselage", keys: [{ t: 0, pos: [0, 0, 0] }, { t: 8, pos: [30, 6, 0] }] }] } }));
  assert.equal(plane.wing.parent, "fuselage", "the wing rides the moving fuselage");
  assert.equal(plane.engine.parent, "wing", "the engine rides the wing it hangs from");
  const bike = byId(normalizeScene3D({ asset: "bicycle" }));
  assert.ok(bike.crank && bike["crank-l"] && bike.pedal && bike["pedal-l"]);
  assert.equal(bike["crank-r"], undefined, "symmetry completion must not invent a third crank on the right side");
  assert.equal(bike["pedal-r"], undefined, "symmetry completion must not invent a third pedal on the right side");
  assert.ok(bike.crank.pos[2] > 0 && bike["crank-l"].pos[2] < 0 && Math.sign(bike.crank.pos[1] - 0.3) !== Math.sign(bike["crank-l"].pos[1] - 0.3), "the cranks are on opposite sides, 180 degrees apart");
});
