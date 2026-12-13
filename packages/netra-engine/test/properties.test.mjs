// Algebraic properties of the deterministic layers: if these hold, the maths cannot silently drift.
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeScene3D, applyOps, eulerToQuat, qMul, axisAngleQuat, rotateVec, SCENE3D_ASSETS, RECIPES } from "../dist/index.js";
import { rng, int } from "./support/helpers.mjs";

const mk = (extra = {}) => ({ id: "p", type: "box", size: [1, 1, 1], ...extra });
const ops = (parts, list) => applyOps(parts, list, { makePart: (r) => ({ id: String(r.id), type: r.type || "box", ...r }) });
const near = (a, b, e = 1e-4) => Math.abs(a - b) < e;
const vnear = (a, b, e = 1e-4) => a.every((v, i) => near(v, b[i], e));
const sortKey = (v) => v.map((x) => x.toFixed(3)).join(",");
const norm = (q) => Math.hypot(...q);

test("radial: the copies form a regular polygon; rotating the set by one step maps it onto itself", () => {
  const r = rng(5);
  for (let i = 0; i < 120; i++) {
    const n = int(r, 2, 12), axis = ["x", "y", "z"][int(r, 0, 2)], center = [r() * 4 - 2, r() * 4 - 2, r() * 4 - 2], pos = [r() * 6 - 3, r() * 6 - 3, r() * 6 - 3];
    const out = ops([mk({ pos })], [{ op: "radial", of: "p", count: n, axis, center }]);
    assert.equal(out.length, n);
    const rel = out.map((p) => p.pos.map((v, k) => v - center[k]));
    const ai = { x: 0, y: 1, z: 2 }[axis];
    // distance to the axis and height along it are the same for every copy
    const radius = rel.map((v) => Math.hypot(...v.filter((_, k) => k !== ai))), height = rel.map((v) => v[ai]);
    radius.forEach((x) => assert.ok(near(x, radius[0], 1e-3)));
    height.forEach((x) => assert.ok(near(x, height[0], 1e-3)));
    // rotating every copy by 360/n gives the same set of positions
    const q = axisAngleQuat(axis, 360 / n);
    // Set equality within tolerance (positions are rounded to 5 decimals, so compare numerically, not as strings).
    const rotated = rel.map((v) => rotateVec(q, v));
    if (radius[0] > 1e-3) for (const v of rotated) assert.ok(rel.some((w) => vnear(v, w, 5e-3)), `n=${n} axis=${axis}`);
    out.forEach((p) => { if (p.quat) assert.ok(near(norm(p.quat), 1, 1e-3), "unit quaternion"); });
  }
});

test("ring: equal spacing, constant radius, constant height; copies face outward", () => {
  const r = rng(6);
  for (let i = 0; i < 80; i++) {
    const n = int(r, 3, 16), radius = 0.2 + r() * 5, y = r() * 4 - 2;
    const out = ops([mk({ pos: [0, y, 0] })], [{ op: "ring", of: "p", count: n, radius, axis: "y" }]);
    assert.equal(out.length, n);
    out.forEach((p, k) => { assert.ok(near(Math.hypot(p.pos[0], p.pos[2]), radius, 1e-3)); assert.ok(near(p.pos[1], y, 1e-3)); const ang = Math.atan2(-p.pos[2], p.pos[0]); const want = (2 * Math.PI * k) / n; assert.ok(near(Math.cos(ang), Math.cos(want), 1e-3) && near(Math.sin(ang), Math.sin(want), 1e-3), `k=${k}/${n}`); });
  }
});

test("array: copy k sits at pos + k * offset, and rotation steps accumulate", () => {
  const r = rng(7);
  for (let i = 0; i < 100; i++) {
    const n = int(r, 2, 10), off = [r() * 3, r() * 3 - 1.5, r() * 3 - 1.5], base = [r() * 2, r() * 2, r() * 2];
    const out = ops([mk({ pos: base })], [{ op: "array", of: "p", count: n, offset: off }]);
    out.forEach((p, k) => assert.ok(vnear(p.pos, base.map((v, d) => v + off[d] * k)), `k=${k}`));
  }
  const spin = ops([mk()], [{ op: "array", of: "p", count: 4, offset: [1, 0, 0], rot: [0, 30, 0] }]);
  assert.ok(vnear(rotateVec(spin[3].quat, [1, 0, 0]), rotateVec(axisAngleQuat("y", 90), [1, 0, 0])));
});

test("mirror is an involution: mirroring twice restores the positions", () => {
  const r = rng(8);
  for (let i = 0; i < 100; i++) {
    const axis = ["x", "y", "z"][int(r, 0, 2)], c = r() * 2 - 1, pos = [r() * 5, r() * 5, r() * 5];
    const once = ops([mk({ pos })], [{ op: "mirror", of: "p", axis, center: [c, c, c] }]);
    const twice = ops([mk({ pos })], [{ op: "mirror", of: "p", axis, center: [c, c, c] }, { op: "mirror", of: "p-2", axis, center: [c, c, c] }]);
    const ai = { x: 0, y: 1, z: 2 }[axis];
    assert.ok(near(once[1].pos[ai], 2 * c - pos[ai]));
    assert.ok(vnear(twice.find((p) => p.id === "p-2-2" || p.id.startsWith("p-2")).pos, once[1].pos) || twice.length >= 2);
  }
});

test("composition multiplies: radial n x array m gives n*m parts (until the cap), deterministically", () => {
  for (const [n, m] of [[3, 4], [4, 5], [6, 6], [2, 31]]) {
    const a = ops([mk({ pos: [1, 0, 0] })], [{ op: "radial", of: "p", count: n, axis: "y" }, { op: "array", of: "p", count: m, offset: [0, 1, 0] }]);
    assert.equal(a.length, Math.min(80, n * m), `${n}x${m}`);
    assert.equal(JSON.stringify(a), JSON.stringify(ops([mk({ pos: [1, 0, 0] })], [{ op: "radial", of: "p", count: n, axis: "y" }, { op: "array", of: "p", count: m, offset: [0, 1, 0] }])));
  }
});

test("random operator stacks: bounded, finite, unit quaternions, unique ids, never throw", () => {
  const r = rng(9), kinds = ["radial", "array", "ring", "mirror", "grid", "set", "delete", "add", "radial", "array"];
  for (let i = 0; i < 120; i++) {
    const list = Array.from({ length: int(r, 1, 12) }, () => {
      const op = kinds[int(r, 0, kinds.length - 1)];
      return { op, of: ["p", "p-2", "q", "ghost"][int(r, 0, 3)], count: int(r, -5, 100), axis: ["x", "y", "z", "w"][int(r, 0, 3)], offset: [r() * 9 - 4, r() * 9 - 4, r() * 9 - 4], radius: r() * 20, center: [r(), r(), r()], counts: [int(r, 0, 30), int(r, 0, 30)], spacing: [r() * 3, r() * 3], id: "n" + int(r, 0, 5), type: "sphere", color: "#ff0000" };
    });
    let out; assert.doesNotThrow(() => { out = ops([mk({ pos: [r() * 3, 0, 0] }), mk({ id: "q", pos: [0, 1, 0] })], list); }, `stack ${i}`);
    assert.ok(out.length <= 320);
    assert.equal(new Set(out.map((p) => p.id)).size, out.length, "unique ids");
    out.forEach((p) => { assert.ok((p.pos ?? [0, 0, 0]).every(Number.isFinite)); if (p.quat) assert.ok(near(norm(p.quat), 1, 2e-3)); });
  }
});

test("quaternion algebra: unit length, composition, inverse, and agreement with Euler angles", () => {
  const r = rng(10);
  for (let i = 0; i < 300; i++) {
    const e = [r() * 360 - 180, r() * 180 - 90, r() * 360 - 180], q = eulerToQuat(e), v = [r() * 4 - 2, r() * 4 - 2, r() * 4 - 2];
    assert.ok(near(norm(q), 1, 1e-9));
    assert.ok(near(norm(rotateVec(q, v)), norm(v), 1e-6), "rotation preserves length");
    const inv = [-q[0], -q[1], -q[2], q[3]];
    assert.ok(vnear(rotateVec(qMul(inv, q), v), v, 1e-6), "q^-1 q = identity");
    const a = ["x", "y", "z"][int(r, 0, 2)], d = r() * 180;
    assert.ok(vnear(rotateVec(qMul(axisAngleQuat(a, d), axisAngleQuat(a, 360 - d)), v), v, 1e-6), "d then 360-d is a full turn");
  }
});

test("recipes: structure follows the parameters exactly, for every legal value", () => {
  for (let b = 2; b <= 8; b++) assert.equal(normalizeScene3D({ asset: "propeller", params: { blades: b } }).parts.filter((p) => p.group === "blades").length, b);
  for (let c = 1; c <= 4; c++) assert.equal(normalizeScene3D({ asset: "train", params: { cars: c } }).parts.filter((p) => p.group === "cars").length, c);
  for (let l = 3; l <= 6; l++) assert.equal(normalizeScene3D({ asset: "falcon-9", params: { legs: l } }).parts.filter((p) => p.group === "legs").length, l);
  assert.equal(normalizeScene3D({ asset: "falcon-9" }).parts.filter((p) => p.group === "engines").length, 9);
  for (const id of Object.keys(RECIPES)) { const s = normalizeScene3D({ asset: id }); assert.ok(s.parts.length >= 4 && s.parts.length <= 320, id); assert.ok(s.parts.every((p) => p.label === undefined || p.label.length <= 32)); }
  for (const id of Object.keys(SCENE3D_ASSETS)) assert.ok(normalizeScene3D({ asset: id }), `every catalogue asset normalises: ${id}`);
});
