// The solid kernel from first principles: exact booleans, headless solids for every part type, analysis and file export.
// Every check is a measured fact (closed edges, Euler characteristic, analytic volumes, parsed files), not a snapshot.
import test from "node:test";
import assert from "node:assert/strict";
import * as CSG from "../src/three/csg.js";
import { partSolid, parseSvgPath, ringsToShapes } from "../src/three/solids.js";
import * as AN from "../src/three/analysis.js";
import { meshScene, analyzeScene, exportScene, EXPORT_FORMATS, sectionMesh, booleanMesh, massProperties, crc32 } from "../dist/geometry/index.js";

const closed = (m) => CSG.edgeDefects(m) === 0;
const near = (a, b, rel, msg) => assert.ok(Math.abs(a / b - 1) <= rel, `${msg}: ${a} vs ${b}`);
const at = (m, t) => CSG.transformMesh(m, [1, 0, 0, 0, 1, 0, 0, 0, 1], t);
const ngon = (n, r) => (n / 2) * r * r * Math.sin((2 * Math.PI) / n);

test("booleans of boxes are exact: union, intersection and difference volumes add up", () => {
  const a = CSG.boxMeshT(2, 2, 2), b = at(CSG.boxMeshT(2, 2, 2), [1, 1, 1]);
  const u = CSG.csg("union", a, b), i = CSG.csg("intersect", a, b), d = CSG.csg("subtract", a, b);
  for (const m of [u, i, d]) assert.ok(m.closed && closed(m), "watertight");
  near(CSG.meshVolume(u), 15, 1e-9, "union"); near(CSG.meshVolume(i), 1, 1e-9, "intersection"); near(CSG.meshVolume(d), 7, 1e-9, "difference");
});

test("booleans of curved solids stay watertight and satisfy V(A)+V(B) = V(A u B) + V(A n B) across random placements", () => {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const makers = [() => CSG.sphereMeshT(0.4 + rnd() * 0.5, { segments: 20 }), () => CSG.boxMeshT(0.5 + rnd(), 0.5 + rnd(), 0.5 + rnd()), () => CSG.cylinderMeshT(0.3 + rnd() * 0.4, 0.3 + rnd() * 0.4, 0.6 + rnd(), 0, { segments: 20 }), () => CSG.torusMeshT(0.6, 0.18, { segments: 20 })];
  for (let k = 0; k < 24; k++) {
    const A = makers[Math.floor(rnd() * 4)](), B = CSG.transformMesh(makers[Math.floor(rnd() * 4)](), CSG.rotMat([rnd() * 90, rnd() * 90, rnd() * 90]), [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]);
    const u = CSG.csg("union", A, B), i = CSG.csg("intersect", A, B), d = CSG.csg("subtract", A, B);
    for (const m of [u, i, d]) assert.ok(closed(m), `case ${k}: closed`);
    const va = CSG.meshVolume(A), vb = CSG.meshVolume(B), vu = CSG.meshVolume(u), vi = CSG.meshVolume(i), vd = CSG.meshVolume(d);
    assert.ok(Math.abs(va + vb - vu - vi) < 1e-6 * (va + vb), `case ${k}: inclusion-exclusion`);
    assert.ok(Math.abs(va - vd - vi) < 1e-6 * (va + vb), `case ${k}: A = (A - B) + (A n B)`);
  }
});

test("exact SDF graphs: a plate with six through holes is one closed solid of genus 6 with the exact volume", () => {
  const plate = CSG.exactSdf({ op: "subtract", of: [{ prim: "box", size: [3, 0.3, 2] }, { mod: "repeat", count: [3, 1, 2], spacing: [0.9, 1, 0.9], of: { prim: "cylinder", r: 0.2, h: 1 } }] }, { segments: 32 });
  const t = AN.topologyOf(plate);
  assert.equal(t.closed, true); assert.equal(t.genus, 6); assert.equal(t.shells, 1);
  near(CSG.meshVolume(plate), 3 * 0.3 * 2 - 6 * ngon(32, 0.2) * 0.3, 1e-9, "volume");
  assert.equal(CSG.exactSdf({ op: "smooth-union", k: 0.2, of: [{ prim: "sphere" }, { prim: "box" }] }), null, "blends are not polyhedral: Surface Nets handles them");
  assert.equal(CSG.isExactSdf({ mod: "twist", of: { prim: "box" } }), false);
});

test("every part type has a closed headless solid with the viewer's defaults", () => {
  const parts = [
    { type: "box" }, { type: "sphere" }, { type: "cylinder" }, { type: "cone" }, { type: "torus" }, { type: "capsule" }, { type: "pipe" },
    { type: "lathe", points: [[0, 0], [0.5, 0], [0.8, 0.5], [0.4, 1], [0, 1]] }, { type: "lathe", points: [[0.5, 0], [0.8, 0], [0.8, 1], [0.5, 1], [0.5, 0]] }, { type: "extrude", points: [[0, 0], [2, 0], [2, 2], [0, 2]], holes: [[[0.5, 0.5], [1.5, 0.5], [1.5, 1.5], [0.5, 1.5]]], bevel: 0.1 },
    { type: "extrude", svg: "M 10 10 a 5 5 0 1 0 10 0 a 5 5 0 1 0 -10 0 z M0,0 C 5,10 15,10 20,0 Q 10,-8 0,0 z" }, { type: "gear", size: [0.5, 0.12, 24, 0.1] },
    { type: "loft", stations: [[0, 0, 0], [1, 1, 0.8], [2, 1.2, 1, 0, 1], [3, 0.2, 0.2]] }, { type: "tube", points: [[0, 0, 0], [1, 1, 0], [2, 0, 1]] },
    { type: "tube", points: [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]], closed: true }, { type: "spring" }, { type: "screw" }, { type: "arrow", dir: [1, 2, 0] },
    { type: "ribbon", points: [[-1, 0, 0], [0, 0.5, 0], [1, 0, 0.5]] }, { type: "sphere", noise: { amp: 0.1 } }, { type: "mesh", base: { type: "box", size: [1, 1, 1] } },
    { type: "sdf", sdf: { op: "subtract", of: [{ prim: "box", size: [1, 1, 1] }, { prim: "sphere", r: 0.6 }] } }, { type: "sdf", sdf: { op: "smooth-union", k: 0.2, of: [{ prim: "sphere", r: 0.5 }, { mod: "translate", by: [0.6, 0, 0], of: { prim: "sphere", r: 0.4 } }] } },
  ];
  for (const p of parts) {
    const m = partSolid(p, {});
    assert.ok(m && m.i.length, p.type + " has triangles");
    assert.ok(closed(m), `${JSON.stringify(p).slice(0, 60)} is closed`);
    assert.ok(CSG.meshVolume(m) > 0, `${p.type} is wound outward`);
  }
  near(CSG.meshVolume(partSolid({ type: "box", bevel: 0 })), 1, 1e-12, "unit box");
  near(CSG.meshVolume(partSolid({ type: "sphere" }, { segments: 96 })), (4 / 3) * Math.PI, 2e-3, "default sphere radius is 1, like the viewer");
  near(CSG.meshVolume(partSolid({ type: "cylinder" }, { segments: 64 })), ngon(64, 0.5), 1e-9, "cylinder 0.5 x 1");
  assert.equal(partSolid({ type: "torus" }).p.filter((_, k) => k % 3 === 2).every((z) => Math.abs(z) <= 0.2 + 1e-9), true, "torus lies in XY, axis Z, like the viewer");
  assert.equal(partSolid({ type: "stream" }), null, "particles have no solid");
  assert.throws(() => partSolid({ type: "proc", code: "return K.box(1)" }), /viewer sandbox/, "model-written code never runs headless");
});

test("SVG paths: arcs, curves and nested holes by the even-odd rule", () => {
  const rings = parseSvgPath("M0 0 H10 V10 H0 Z M3 3 V7 H7 V3 Z M4 4 h2 v2 h-2 z");
  assert.equal(rings.length, 3);
  const shapes = ringsToShapes(rings);
  assert.equal(shapes.length, 2, "outer with a hole, plus an island inside the hole");
  assert.equal(shapes.find((s) => s.holes.length === 1).holes.length, 1);
  const circle = partSolid({ type: "extrude", svg: "M 10 10 a 5 5 0 1 0 10 0 a 5 5 0 1 0 -10 0 z", depth: 1 });
  near(CSG.meshVolume(circle), Math.PI * 25, 2e-3, "arc circle area x depth");
  assert.throws(() => parseSvgPath("M 0 0 L 1 x"), /svg path/);
});

test("analysis: Euler characteristic, genus, inertia, sections, clearance and contacts are exact on known shapes", () => {
  const box = CSG.boxMeshT(2, 1, 3);
  const r = AN.analyzeMesh(box, { inertia: true });
  assert.deepEqual([r.V, r.E, r.F, r.chi, r.genus], [8, 18, 12, 2, 0]);
  assert.deepEqual(r.inertia.map((row, k) => row[k]), [5, 6.5, 2.5], "I = m(b^2 + c^2)/12 on each axis");
  assert.equal(AN.topologyOf(partSolid({ type: "torus" })).genus, 1);
  const pipe = partSolid({ type: "pipe" }, { segments: 64 });
  const s = AN.section(pipe, { axis: "y", at: 0.1 });
  assert.deepEqual([s.islands, s.holes], [1, 1]);
  near(s.area, ngon(64, 0.5) - ngon(64, 0.375), 1e-9, "annulus area");
  assert.equal(AN.clearance(box, at(box, [2.5, 0, 0])).distance, 0.5);
  assert.equal(AN.clearance(box, at(box, [1.5, 0.2, 0.1])).crossing, true, "offset overlap crosses transversally");
  near(AN.overlapVolume(box, at(box, [1.5, 0, 0])), 0.5 * 1 * 3, 1e-9, "flush overlap measured exactly");
  assert.equal(AN.overlapVolume(box, at(box, [2, 0, 0])), 0, "face contact shares no volume");
  assert.equal(AN.contactGraph([{ id: "a", ...box }, { id: "b", ...at(box, [1.5, 0, 0]) }])[0].kind, "INTERSECTING", "shared extents still overlap");
  const graph = AN.contactGraph([{ id: "a", ...box }, { id: "b", ...at(box, [2, 0, 0]) }, { id: "c", ...at(box, [2.02, 0, 3.01]) }, { id: "in", ...CSG.boxMeshT(0.2, 0.2, 0.2) }]);
  const kind = (x, y) => graph.find((g) => g.a === x && g.b === y).kind;
  assert.equal(kind("a", "b"), "CONTACT"); assert.equal(kind("b", "c"), "NEAR"); assert.equal(kind("a", "in"), "INTERSECTING");
  assert.ok(Math.abs(AN.windingNumber(box, [0, 0, 0]) - 1) < 1e-9 && Math.abs(AN.windingNumber(box, [5, 0, 0])) < 1e-9);
  assert.deepEqual(AN.symmetry(partSolid({ type: "arrow" })).map((q) => q.symmetric), [true, false, true], "an arrow along +Y mirrors in x and z, not y");
  near(AN.wallThickness(pipe).min, 0.125, 0.01, "pipe wall");
});

test("meshScene + analyzeScene: an assembly reports closed parts, genus, what intersects and what floats", () => {
  const scene = { parts: [
    { id: "base", type: "box", size: [3, 0.3, 2], pos: [0, 0.15, 0], bevel: 0 },
    { id: "post", type: "cylinder", size: [0.2, 0.2, 1.4], pos: [0.8, 1, 0.4] },
    { id: "gear", type: "gear", size: [0.5, 0.12, 24, 0.12], pos: [-0.6, 0.36, 0], rot: [90, 0, 0] },
    { id: "lost", type: "sphere", size: [0.2], pos: [0, 3, 0] },
  ] };
  const rep = analyzeScene(scene, { segments: 32 });
  assert.equal(rep.parts.length, 4);
  assert.ok(rep.parts.every((p) => p.closed));
  assert.equal(rep.parts.find((p) => p.id === "gear").genus, 1, "a gear with a bore has one hole");
  assert.deepEqual(rep.totals.floating, ["lost"]);
  const kind = (a, b) => rep.contacts.find((c) => c.a === a && c.b === b)?.kind;
  assert.equal(kind("base", "post"), "CONTACT", "the post stands on the base");
  assert.equal(kind("base", "gear"), "INTERSECTING", "the bevelled gear dips 5 thousandths into the base");
  const cut = sectionMesh(meshScene(scene).filter((m) => m.id === "base"), { axis: "y", at: 0.15 });
  near(cut.area, 6, 1e-9, "section through the base");
  const holed = booleanMesh("subtract", meshScene(scene)[0], meshScene({ parts: [{ id: "h", type: "cylinder", size: [0.3, 0.3, 2] }] }, { segments: 32 })[0]);
  assert.equal(holed.closed, true);
  near(massProperties(holed).volume, 3 * 0.3 * 2 - ngon(32, 0.3) * 0.3, 1e-9, "bored base");
});

test("export: GLB, 3MF, STL, OBJ, PLY, STEP and SVG are well-formed files", () => {
  const scene = { parts: [{ id: "a", type: "box", bevel: 0, material: "gold" }, { id: "b", type: "sphere", size: [0.5], pos: [2, 0, 0], color: "#ff0000" }] };
  const files = Object.fromEntries(Object.keys(EXPORT_FORMATS).map((f) => [f, exportScene(scene, f, { name: "t" })]));
  const glb = files.glb.data, dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  assert.equal(dv.getUint32(0, true), 0x46546c67); assert.equal(dv.getUint32(8, true), glb.length);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + dv.getUint32(12, true))));
  assert.equal(json.meshes.length, 2); assert.equal(json.materials[0].pbrMetallicRoughness.metallicFactor, 1);
  assert.equal(json.accessors[0].max[0], 0.5);
  const stl = files.stl.data, sv = new DataView(stl.buffer, stl.byteOffset, stl.byteLength), n = sv.getUint32(80, true);
  assert.equal(stl.length, 84 + 50 * n);
  for (const f of ["3mf", "obj"]) {
    const z = files[f].data, zv = new DataView(z.buffer, z.byteOffset, z.byteLength);
    assert.equal(zv.getUint32(0, true), 0x04034b50, f + " is a zip");
    const nameLen = zv.getUint16(26, true), size = zv.getUint32(18, true), body = z.subarray(30 + nameLen, 30 + nameLen + size);
    assert.equal(crc32(body), zv.getUint32(14, true), f + " entry CRC-32 matches");
  }
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926, "CRC-32 check value");
  assert.match(files.step.data, /^ISO-10303-21;[\s\S]*FACETED_BREP\('a'[\s\S]*END-ISO-10303-21;\n$/);
  assert.match(new TextDecoder().decode(files.ply.data.subarray(0, 200)), /element vertex \d+/);
  assert.match(files.svg.data, /<svg[\s\S]*FRONT[\s\S]*TOP[\s\S]*RIGHT[\s\S]*<\/svg>/);
  assert.match(files["stl-ascii"].data, /^solid a\n {2}facet normal/);
});

test("a lathe is revolved exactly as the viewer draws it: an open profile stays an open wall, never filled to the axis", () => {
  const open = partSolid({ type: "lathe", points: [[0.5, 0], [0.8, 0.5], [0.4, 1]] }, {});
  assert.equal(open.sheet, true, "a profile that does not return to the axis is an open surface (a band, a duct, a hood)");
  assert.ok(open.p.every((_, k) => k % 3 === 1 || Math.hypot(open.p[k - (k % 3)], open.p[k - (k % 3) + 2]) > 0.39), "no vertex on the axis: nothing was filled in");
  assert.ok(!partSolid({ type: "lathe", points: [[0, 0], [0.5, 0], [0.4, 1], [0, 1]] }, {}).sheet, "axis to axis is a solid");
  assert.ok(!partSolid({ type: "lathe", points: [[0.5, 0], [0.8, 0], [0.8, 1], [0.5, 1], [0.5, 0]] }, {}).sheet, "a closed loop is a closed ring");
});
