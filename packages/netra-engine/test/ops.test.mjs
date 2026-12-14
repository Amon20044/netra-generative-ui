import test from "node:test";
import assert from "node:assert/strict";
import { normalizeScene3D, eulerToQuat, qMul, axisAngleQuat, rotateVec, SCENE3D_ASSETS, predictAsset, THREE_ENGINE_SOURCE } from "../dist/index.js";

const close = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);
const vclose = (a, b) => a.forEach((v, i) => close(v, b[i]));
const part = (id, extra = {}) => ({ id, type: "box", size: [1, 1, 1], ...extra });

test("quaternion maths follows the three.js XYZ convention", () => {
  vclose(rotateVec(axisAngleQuat("y", 90), [1, 0, 0]), [0, 0, -1]);
  vclose(rotateVec(axisAngleQuat("z", 90), [1, 0, 0]), [0, 1, 0]);
  vclose(rotateVec(axisAngleQuat("x", 90), [0, 1, 0]), [0, 0, 1]);
  const q = qMul(axisAngleQuat("y", 90), axisAngleQuat("y", 90));
  vclose(rotateVec(q, [1, 0, 0]), [-1, 0, 0]);
  vclose(rotateVec(eulerToQuat([0, 90, 0]), [1, 0, 0]), [0, 0, -1]);
  close(Math.hypot(...eulerToQuat([33, 71, -12])), 1);
});

test("radial: copies are exactly evenly spaced about an axis through the centre; pivots follow", () => {
  const s = normalizeScene3D({ parts: [part("blade", { pos: [2, 1, 0], anim: { type: "spin", axis: "y", pivot: [0, 1, 0] } })], ops: [{ op: "radial", of: "blade", count: 4, axis: "y", center: [0, 1, 0] }] });
  assert.deepEqual(s.parts.map((p) => p.id), ["blade", "blade-2", "blade-3", "blade-4"]);
  vclose(s.parts[1].pos, [0, 1, -2]);
  vclose(s.parts[2].pos, [-2, 1, 0]);
  vclose(s.parts[3].pos, [0, 1, 2]);
  vclose(s.parts[1].anim.pivot, [0, 1, 0]);
  assert.ok(s.parts.every((p) => (p.group ?? p.id) === (s.parts[0].group ?? "blade") || p.group === "blade"));
  vclose(rotateVec(s.parts[1].quat, [1, 0, 0]), [0, 0, -1]);
  // an off-axis pivot travels with its copy
  const w = normalizeScene3D({ parts: [part("w", { pos: [1, 0, 0], anim: { type: "spin", pivot: [1, 0, 0] } })], ops: [{ op: "radial", of: "w", count: 2, axis: "y" }] });
  vclose(w.parts[1].anim.pivot, [-1, 0, 0]);
});

test("array, grid, mirror, ring and set behave like their Blender namesakes", () => {
  const arr = normalizeScene3D({ parts: [part("car", { pos: [0, 1, 0], group: "cars" })], ops: [{ op: "array", of: "car", count: 3, offset: [3, 0, 0] }] });
  assert.deepEqual(arr.parts.map((p) => p.pos), [[0, 1, 0], [3, 1, 0], [6, 1, 0]]);
  assert.ok(arr.parts.every((p) => p.group === "cars"));
  const spin = normalizeScene3D({ parts: [part("p")], ops: [{ op: "array", of: "p", count: 3, offset: [0, 1, 0], rot: [0, 30, 0] }] });
  vclose(rotateVec(spin.parts[2].quat, [1, 0, 0]), [Math.cos(Math.PI / 3), 0, -Math.sin(Math.PI / 3)]);

  const grid = normalizeScene3D({ parts: [part("t")], ops: [{ op: "grid", of: "t", counts: [3, 2], spacing: [2, 5] }] });
  assert.equal(grid.parts.length, 6);
  assert.ok(grid.parts.some((p) => p.pos?.[0] === 4 && p.pos?.[2] === 5));

  const mir = normalizeScene3D({ parts: [part("fin", { pos: [2, 0, 1], scale: 1 })], ops: [{ op: "mirror", of: "fin", axis: "x" }] });
  assert.deepEqual(mir.parts[1].pos, [-2, 0, 1]);
  assert.deepEqual(mir.parts[1].scale, [-1, 1, 1]);

  const ring = normalizeScene3D({ parts: [part("e", { pos: [0, -0.2, 0], group: "engines" })], ops: [{ op: "ring", of: "e", count: 8, radius: 0.3, axis: "y" }] });
  assert.equal(ring.parts.length, 8);
  ring.parts.forEach((p) => { close(Math.hypot(p.pos[0], p.pos[2]), 0.3); close(p.pos[1], -0.2); });
  close(ring.parts[0].pos[0], 0.3);
  vclose(ring.parts[2].pos, [0, -0.2, -0.3]);

  const set = normalizeScene3D({ parts: [part("a", { group: "g" }), part("b", { group: "g" })], ops: [{ op: "set", of: "g", color: "#ff0000", label: "Group" }, { op: "delete", of: "b" }] });
  assert.equal(set.parts.length, 1);
  assert.equal(set.parts[0].color, "#ff0000");
});

test("ops are bounded, order-dependent, skip junk and never throw", () => {
  const bomb = normalizeScene3D({ parts: [part("x")], ops: [{ op: "radial", of: "x", count: 99999 }, { op: "array", of: "x-2", count: 99999, offset: [1, 0, 0] }, { op: "grid", of: "x", counts: [99, 99] }, null, 5, { op: "nope" }, { op: "radial", of: "ghost" }] });
  assert.ok(bomb.parts.length <= 320);
  const ordered = normalizeScene3D({ parts: [part("a")], ops: [{ op: "array", of: "a", count: 2, offset: [1, 0, 0] }, { op: "mirror", of: "a", axis: "x", center: [0, 0, 0] }] });
  assert.equal(ordered.parts.length, 4, "the mirror sees the array copy because ops run in order");
  const adds = normalizeScene3D({ ops: [{ op: "add", id: "cube", type: "box", size: [1, 1, 1] }, { op: "add", id: "cube", type: "sphere" }, { op: "radial", of: "cube", count: 3, axis: "z" }] });
  assert.equal(adds.parts.length, 3, "duplicate ids are refused; ops alone can build a scene");
});

test("recipes: propeller, train and falcon-9 are built from parts + ops, deterministically", () => {
  for (const id of ["propeller", "train", "falcon-9"]) assert.ok(SCENE3D_ASSETS[id].recipe, id);
  assert.equal(predictAsset("SpaceX"), "falcon-9");
  assert.equal(predictAsset("wind turbine"), "propeller");
  assert.equal(predictAsset("locomotive"), "train");
  assert.equal(predictAsset("steam locomotive"), undefined, "not a listed alias: reported, not guessed");

  const prop = normalizeScene3D({ asset: "propeller", params: { blades: 5 } });
  assert.equal(prop.asset, undefined, "a recipe needs no engine asset");
  assert.equal(prop.always, true);
  const blades = prop.parts.filter((p) => p.group === "blades");
  assert.equal(blades.length, 5);
  blades.forEach((b) => close(Math.hypot(b.pos[0], b.pos[2]), 1.15));
  assert.ok(blades.every((b) => b.anim.type === "spin" && b.anim.pivot[1] === 0.3));
  assert.deepEqual(normalizeScene3D({ asset: "propeller", params: { blades: 5 } }), prop, "pure and repeatable");

  const train = normalizeScene3D({ asset: "locomotive", params: { cars: 2 } });
  assert.equal(train.view, "front");
  assert.equal(train.parts.filter((p) => p.group === "cars").length, 2);
  assert.equal(train.parts.filter((p) => p.group === "wheels").length, (3 + 4) * 2, "wheels: (3 loco + 4 car) mirrored to both sides");
  assert.equal(train.parts.filter((p) => p.group === "track" && p.id.startsWith("sleeper")).length, 24);
  assert.ok(train.parts.length <= 320);

  const f9 = normalizeScene3D({ asset: "falcon9" });
  assert.equal(f9.parts.filter((p) => p.group === "engines").length, 9, "centre engine + a ring of eight");
  assert.equal(f9.parts.filter((p) => p.group === "legs").length, 4);
  assert.equal(f9.parts.filter((p) => p.group === "grid-fins").length, 4);
  assert.deepEqual(normalizeScene3D({ asset: "falcon-9", params: { legs: 99 } }).parts.filter((p) => p.group === "legs").length, 6);

  assert.match(THREE_ENGINE_SOURCE, /ps\.quat/);
  assert.match(THREE_ENGINE_SOURCE, /anim\.pivot/);
});
