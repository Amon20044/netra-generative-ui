import test from "node:test";
import assert from "node:assert/strict";
import { boxMesh, cylinderMesh, bevel, subdivide, loopCut, extrude, selectEdges, selectFaces, buildMesh, meshToArrays, sanitizeEdits, normalizeScene3D, applyScenePatch, describeScene, MESH_LIMITS } from "../dist/index.js";

const stats = (m) => {
  const E = new Map();
  m.faces.forEach((f) => f.v.forEach((a, i) => { const b = f.v[(i + 1) % f.v.length], k = a < b ? `${a}_${b}` : `${b}_${a}`; E.set(k, (E.get(k) ?? 0) + 1); }));
  const used = new Set(m.faces.flatMap((f) => f.v));
  let vol = 0;
  for (const f of m.faces) for (let i = 1; i < f.v.length - 1; i++) { const a = m.verts[f.v[0]], b = m.verts[f.v[i]], c = m.verts[f.v[i + 1]]; vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; }
  return { V: used.size, E: E.size, F: m.faces.length, chi: used.size - E.size + m.faces.length, manifold: [...E.values()].every((c) => c === 2), vol };
};
const closed = (m, msg) => { const s = stats(m); assert.ok(s.manifold && s.chi === 2 && s.vol > 0, `${msg}: ${JSON.stringify(s)}`); return s; };

test("mesh kit: Catmull-Clark matches the textbook counts and converges toward the smooth limit", () => {
  const c = boxMesh(1, 1, 1);
  assert.deepEqual([stats(c).V, stats(c).E, stats(c).F], [8, 12, 6]);
  const s1 = stats(subdivide(c, 1)); assert.deepEqual([s1.V, s1.E, s1.F, s1.chi], [26, 48, 24, 2]);
  const s2 = stats(subdivide(c, 2)); assert.deepEqual([s2.V, s2.E, s2.F, s2.chi], [98, 192, 96, 2]);
  assert.ok(s2.vol < s1.vol && s1.vol < 1, "the cube shrinks toward a rounded blob");
  assert.ok(stats(subdivide(c, 9)).F <= MESH_LIMITS.maxFaces * 2, "levels are capped");
});

test("mesh kit: creases keep edges sharp through subdivision (semi-sharp, decaying per level)", () => {
  const c = boxMesh(1, 1, 1);
  const all = stats(subdivide(c, 2, { all: true }, 5)).vol, none = stats(subdivide(c, 2)).vol, top = stats(subdivide(c, 2, { tag: "top" }, 5)).vol;
  assert.ok(all > 0.99, "every edge creased: the cube stays a cube"); assert.ok(none < 0.36, "no creases: a rounded blob");
  assert.ok(top > none + 0.05 && top < all, "creasing only the top edges keeps the top crisp and softens the rest");
  const soft = stats(subdivide(c, 2, { all: true }, 1)).vol;
  assert.ok(soft > none && soft < all, "sharpness 1 is only sharp for one level");
});

test("mesh kit: loop cuts add edge rings without changing the shape", () => {
  const c = boxMesh(1, 1, 1);
  const one = closed(loopCut(c, "y", 0.5, 1), "one cut"); assert.deepEqual([one.V, one.E, one.F], [12, 20, 10]);
  const three = closed(loopCut(c, "y", 0.5, 3), "three cuts"); assert.deepEqual([three.V, three.E, three.F], [20, 36, 18]);
  assert.ok(Math.abs(one.vol - 1) < 1e-9, "volume unchanged");
  const cyl = closed(loopCut(cylinderMesh(0.5, 1, 12), "y", 0.3, 1), "cylinder cut"); assert.equal(cyl.F, 12 * 2 + 2);
  const cutTags = loopCut(c, "y", 0.5, 1).faces.map((f) => f.tag).sort();
  assert.equal(cutTags.filter((t) => t === "front").length, 2, "both halves keep the name of the face they came from");
});

test("mesh kit: edge-selective bevel is real topology: closed manifolds for single edges, loops, all edges, and rounded profiles", () => {
  const c = boxMesh(1, 1, 1);
  const one = closed(bevel(c, { between: ["top", "front"] }, 0.1, 1), "one edge"); assert.ok(one.vol < 1 && one.vol > 0.99, "one chamfered edge removes a sliver");
  const loop = closed(bevel(c, { tag: "top" }, 0.08, 1), "top loop");
  const all = closed(bevel(c, { all: true }, 0.1, 1), "all edges"); assert.deepEqual([all.V, all.E, all.F], [24, 48, 26]);
  const round = closed(bevel(c, { all: true }, 0.1, 3), "rounded"), chamfer = stats(bevel(c, { all: true }, 0.1, 1));
  assert.ok(round.vol > chamfer.vol, "a rounded profile removes less than a flat chamfer");
  closed(bevel(c, { angle: 60 }, 0.1, 2), "by angle");
  closed(bevel(cylinderMesh(0.5, 1, 12), { between: ["top", "side"] }, 0.08, 2), "cylinder rim");
  assert.ok(loop.vol < 1 && loop.vol > 0.95);
  // widths are clamped: a huge width never inverts the mesh
  closed(bevel(c, { all: true }, 50, 1), "clamped");
  // faces created by a bevel are named, so the bevel itself is addressable
  const tags = new Set(bevel(c, { between: ["top", "front"] }, 0.1, 1).faces.map((f) => f.tag));
  assert.ok(tags.has("bevel:front|top") && tags.has("bevel-end") && tags.has("top") && tags.has("front"));
  assert.equal(bevel(c, { tag: "nope" }, 0.1).faces.length, 6, "selecting nothing changes nothing");
});

test("mesh kit: extrude, inset and point (scale 0) operate on named faces", () => {
  const c = boxMesh(1, 1, 1);
  const e = closed(extrude(c, { tag: "top" }, 0.5, 0.5), "extrude"); assert.equal(e.F, 10); assert.ok(e.vol > 1);
  const pt = extrude(c, { tag: "top" }, 0.6, 0);
  assert.ok(stats(pt).manifold, "a pyramid cap (scale 0) collapses the ring to a point");
  const ins = extrude(c, { normal: "+y" }, 0, 0.7); assert.ok(Math.abs(stats(ins).vol - 1) < 1e-9, "inset keeps the volume");
  assert.equal(selectFaces(c, { normal: "+x" }).length, 1); assert.equal(selectFaces(c, { all: true }).length, 6);
  assert.equal(selectEdges(c, { between: ["top", "front"] }).size, 1); assert.equal(selectEdges(c, { tag: "top" }).size, 4); assert.equal(selectEdges(c, { angle: 80 }).size, 12);
  assert.equal(selectEdges(c, { between: ["top", "nope"] }).size, 0);
});

test("mesh kit: names survive a whole pipeline, and the mesh triangulates with crease-angle shading", () => {
  const m = buildMesh({ prim: "box", size: [1, 1, 1] }, [{ op: "loopcut", axis: "y", at: 0.5, count: 2 }, { op: "bevel", edges: { between: ["top", "front"] }, width: 0.08, segments: 3 }, { op: "subdivide", levels: 1 }, { op: "extrude", faces: { tag: "top" }, distance: 0.3, scale: 0.4 }]);
  closed(m, "pipeline");
  const tags = new Set(m.faces.map((f) => f.tag));
  for (const t of ["front", "back", "left", "right", "bottom", "top", "bevel:front|top", "extrude:top"]) assert.ok(tags.has(t), `${t} survives`);
  const a = meshToArrays(m, 35);
  assert.equal(a.positions.length, a.normals.length); assert.ok(a.positions.length % 9 === 0);
  for (let i = 0; i < a.normals.length; i += 3) assert.ok(Math.abs(Math.hypot(a.normals[i], a.normals[i + 1], a.normals[i + 2]) - 1) < 1e-3, "unit normals");
  // a flat cube keeps its hard edges; a subdivided one is smooth
  const flat = meshToArrays(boxMesh(1, 1, 1), 35), nrmSet = new Set(); for (let i = 0; i < flat.normals.length; i += 3) nrmSet.add(flat.normals.slice(i, i + 3).map((v) => Math.round(v)).join());
  assert.equal(nrmSet.size, 6, "six face normals only: edges stay hard");
});

test("mesh kit: untrusted edits are validated, bounded and never throw", () => {
  assert.deepEqual(sanitizeEdits([{ op: "bevel", edges: { between: ["top", "front"] }, width: 9, segments: 99 }, { op: "evil" }, { op: "extrude", faces: { normal: "+y" }, distance: 1 }, { op: "bevel" }, null, 5]).map((e) => e.op), ["bevel", "extrude"]);
  assert.equal(sanitizeEdits("nope").length, 0);
  assert.equal(sanitizeEdits(Array.from({ length: 50 }, () => ({ op: "loopcut" }))).length, MESH_LIMITS.maxOps);
  assert.doesNotThrow(() => buildMesh({ prim: "box", size: [Infinity, -3, "x"] }, [{ op: "bevel", edges: { all: true }, width: NaN }, { op: "subdivide", levels: 99 }, { op: "extrude", faces: { all: true }, distance: 1e9, scale: -4 }]));
  const huge = buildMesh({ prim: "box" }, Array.from({ length: 12 }, () => ({ op: "subdivide", levels: 3 })));
  assert.ok(huge.faces.length <= MESH_LIMITS.maxFaces * 8, "the face budget stops runaway subdivision");
});

// ------------------------------------------------------------------ integration: parts, graph, CRUD, names
test("scene: a part with an edit stack becomes a mesh, keeps its primitive, and is idempotent", () => {
  const s = normalizeScene3D({ parts: [{ id: "blade", type: "box", size: [2, 0.1, 0.4], pos: [1, 0, 0], color: "#d97757", edit: [{ op: "bevel", edges: { between: ["top", "front"] }, width: 0.03, segments: 2 }, { op: "subdivide", levels: 1 }] }] });
  const p = s.parts[0];
  assert.equal(p.type, "mesh"); assert.deepEqual(p.base, { type: "box", size: [2, 0.1, 0.4] }); assert.equal(p.edit.length, 2); assert.equal(p.size, undefined);
  assert.equal(JSON.stringify(normalizeScene3D(s)), JSON.stringify(s));
  assert.equal(normalizeScene3D({ parts: [{ id: "x", type: "sphere", edit: [{ op: "bevel", edges: { all: true } }] }] }).parts[0].type, "sphere", "edits apply to boxes and cylinders; other shapes ignore them");
  assert.equal(normalizeScene3D({ parts: [{ id: "x", type: "box", edit: [{ op: "evil" }] }] }).parts[0].type, "box", "no valid edit, no change");
});

test("CRUD on the edit stack: add, update, remove steps by index or kind; sizes edit the base primitive", () => {
  let s = normalizeScene3D({ parts: [{ id: "blade", type: "box", size: [2, 0.1, 0.4] }, { id: "hub", type: "sphere", size: [0.3], modifiers: [{ mod: "round", r: 0.02 }, { mod: "shell", t: 0.05 }] }] });
  let r = applyScenePatch(s, [{ op: "edit.add", id: "blade", step: { op: "bevel", edges: { between: ["top", "front"] }, width: 0.03 } }, { op: "edit.add", id: "blade", step: { op: "subdivide", levels: 1, crease: { tag: "top" }, sharpness: 3 } }]);
  assert.ok(r.report.every((x) => x.ok), JSON.stringify(r.report)); assert.equal(r.spec.parts.find((p) => p.id === "blade").edit.length, 2);
  r = applyScenePatch(r.spec, [{ op: "edit.update", id: "blade", kind: "bevel", set: { width: 0.06, segments: 3 } }, { op: "update", id: "blade", set: { size: [3, 0.1, 0.4] } }]); assert.ok(r.report.every((x) => x.ok));
  const blade = r.spec.parts.find((p) => p.id === "blade");
  assert.equal(blade.edit[0].width, 0.06); assert.equal(blade.edit[0].segments, 3); assert.deepEqual(blade.base.size, [3, 0.1, 0.4]);
  r = applyScenePatch(r.spec, [{ op: "edit.remove", id: "blade", kind: "subdivide" }, { op: "edit.remove", id: "blade", index: 5 }]);
  assert.deepEqual(r.report.map((x) => x.ok), [true, false]); assert.equal(r.spec.parts.find((p) => p.id === "blade").edit.length, 1);
  r = applyScenePatch(r.spec, [{ op: "edit.remove", id: "blade", index: 0 }]);
  assert.equal(r.spec.parts.find((p) => p.id === "blade").type, "box", "no edits left: back to the plain box");
  // modifiers now survive the bake, so they can be updated after the fact
  const m = applyScenePatch(s, [{ op: "modifier.update", id: "hub", index: 1, set: { t: 0.2 } }, { op: "modifier.remove", id: "hub", mod: "round" }, { op: "update", id: "hub", set: { size: [0.5] } }]);
  assert.ok(m.report.every((x) => x.ok), JSON.stringify(m.report));
  const hub = m.spec.parts.find((p) => p.id === "hub");
  assert.equal(hub.modifiers.length, 1); assert.equal(hub.modifiers[0].t, 0.2); assert.equal(hub.base.size[0], 0.5); assert.equal(hub.sdf.mod, "shell");
  assert.match(describeScene(r.spec), /blade/);
});
