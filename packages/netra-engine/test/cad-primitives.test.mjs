// CAD primitives: real gears, custom point-by-point meshes, and 2D sketches (outline + holes, or an SVG path) extruded into solids.
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeScene3D, normalizeScene3DReport, inspectScene } from "../dist/index.js";

const part = (p) => normalizeScene3D({ parts: [p] })?.parts.find((x) => x.id === p.id);

test("gear: size is [radius, thickness, teeth, bore], clamped to buildable values", () => {
  const g = part({ id: "drive", type: "gear", size: [0.5, 0.1, 24, 0.08] });
  assert.deepEqual(g.size, [0.5, 0.1, 24, 0.08]);
  const wild = part({ id: "w", type: "gear", size: [0.5, 0.1, 3.4, 9] });
  assert.equal(wild.size[2], 6, "at least 6 teeth");
  assert.ok(wild.size[3] <= 0.35, "bore stays inside the gear");
  const bare = part({ id: "b", type: "gear" });
  assert.equal(bare.size.length, 4);
  assert.ok(Number.isInteger(bare.size[2]));
});

test("polymesh: vertices and faces kept; faces pointing at missing points are dropped and reported", () => {
  const tetra = { id: "tet", type: "polymesh", vertices: [[0, 1, 0], [-1, -1, 1], [1, -1, 1], [0, -1, -1]], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] };
  const p = part(tetra);
  assert.equal(p.vertices.length, 4);
  assert.equal(p.faces.length, 4);
  const { spec, repairs } = normalizeScene3DReport({ parts: [{ ...tetra, faces: [...tetra.faces, [0, 1, 9], [0, 1]] }] });
  assert.equal(spec.parts[0].faces.length, 4);
  assert.ok(repairs.some((r) => r.kind === "lost" && /polymesh/.test(r.message) && /2 face/.test(r.message)), "the dropped faces are reported, not silent");
  const quad = part({ id: "q", type: "polymesh", vertices: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], faces: [[0, 1, 2, 3]] });
  assert.equal(quad.faces[0].length, 4, "quads are accepted (split into triangles when rendered)");
});

test("extrude: holes and SVG outlines pass; unsafe SVG text never reaches the page", () => {
  const plate = part({ id: "plate", type: "extrude", depth: 0.1, points: [[-1, -1], [1, -1], [1, 1], [-1, 1]], holes: [[[-0.2, -0.2], [0.2, -0.2], [0.2, 0.2], [-0.2, 0.2]]] });
  assert.equal(plate.holes.length, 1);
  assert.equal(plate.holes[0].length, 4);
  const arc = part({ id: "arc", type: "extrude", depth: 0.2, svg: "M0 0 L2 0 A1 1 0 0 1 2 2 L0 2 Z" });
  assert.equal(arc.svg, "M0 0 L2 0 A1 1 0 0 1 2 2 L0 2 Z");
  const evil = part({ id: "evil", type: "extrude", depth: 0.2, svg: 'M0 0"/><script>alert(1)</script>' });
  assert.equal(evil.svg, undefined, "only path commands and numbers are allowed");
});

test("the inspector measures new primitives by their real extent (no false overlaps or floating parts)", () => {
  const spec = normalizeScene3D({
    parts: [
      { id: "base", type: "box", size: [3, 0.2, 2], pos: [0, -0.1, 0] },
      { id: "g1", type: "gear", size: [0.5, 0.1, 20, 0.06], pos: [-0.55, 0.6, 0] },
      { id: "g2", type: "gear", size: [0.5, 0.1, 20, 0.06], pos: [0.55, 0.6, 0] },
      { id: "wedge", type: "polymesh", pos: [0, 0.5, 0.7], vertices: [[0, 0.5, 0], [-0.3, -0.5, 0.2], [0.3, -0.5, 0.2], [0, -0.5, -0.2]], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] },
    ],
  });
  assert.ok(spec, "the scene normalises");
  const report = inspectScene(spec);
  assert.ok(Array.isArray(report.issues));
  assert.ok(!report.issues.some((i) => i.severity === "error" && /wedge/.test(i.message)), "the polymesh sits on the base by its true extent");
});
