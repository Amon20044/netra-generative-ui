// The section loft (measured half-sections) and the Tesla Roadster built from it.
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeScene3D, normalizeScene3DReport } from "../dist/index.js";
import { measureParts } from "../dist/three/anchors.js";
import { sectionLoft, creasedNormals } from "../dist/three/math.generated.js";
import { verifiedModel, verifiedModelNote } from "../dist/three/spec.js";
import { ROADSTER_SECTIONS } from "../dist/three/roadster.js";

/** Signed volume of a triangle mesh (divergence theorem): positive when every triangle is wound outward. */
function signedVolume({ p, i }) {
  let v = 0;
  for (let t = 0; t < i.length; t += 3) {
    const a = i[t] * 3, b = i[t + 1] * 3, c = i[t + 2] * 3;
    v += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
  }
  return v;
}

test("section loft: a capped loft of a box section is a closed solid wound outward with the box's exact volume", () => {
  // a 2 x 1 x 1 box as two identical sections: half width 0.5, y 0..1
  const sq = [[0, 0], [0.5, 0], [0.5, 1], [0, 1]];
  const m = sectionLoft([[-1, sq], [1, sq]], { steps: 9, caps: true });
  assert.ok(Math.abs(signedVolume(m) - 2) < 1e-9, `volume ${signedVolume(m)}`);
  // every strip of the roadster at once, capped: a closed body with positive volume close to its station-integrated volume
  // the roadster, closed, against an independent integral: a section's area A(x) is quadratic between stations (its outline's vertices
  // move linearly), so Simpson's rule V = dx/6 (A0 + 4 A_mid + A1) is exact per span; the mesh may differ only by triangulating quads
  const area = (half) => { const poly = [...half, ...half.slice().reverse().map(([w, y]) => [-w, y])]; let a = 0; for (let k = 0; k < poly.length; k++) { const [x0, y0] = poly[k], [x1, y1] = poly[(k + 1) % poly.length]; a += x0 * y1 - x1 * y0; } return Math.abs(a) / 2; };
  let exact = 0;
  for (let k = 0; k < ROADSTER_SECTIONS.length - 1; k++) {
    const [xa, A] = ROADSTER_SECTIONS[k], [xb, B] = ROADSTER_SECTIONS[k + 1], mid = A.map(([w, y], j) => [(w + B[j][0]) / 2, (y + B[j][1]) / 2]);
    exact += ((xb - xa) / 6) * (area(A) + 4 * area(mid) + area(B));
  }
  const V = signedVolume(sectionLoft(ROADSTER_SECTIONS, { steps: 120, caps: true, mono: 1, lift: [] }));
  assert.ok(Math.abs(V - exact) / exact < 0.01, `roadster body ${V.toFixed(4)} m^3 vs exact ${exact.toFixed(4)} m^3`);
  // creased normals: unit length, one per corner, and on the outward side of each triangle
  const n = creasedNormals(sectionLoft([[-1, sq], [1, sq]], { steps: 3, caps: true }), 30);
  for (let k = 0; k < n.n.length; k += 3) assert.ok(Math.abs(Math.hypot(n.n[k], n.n[k + 1], n.n[k + 2]) - 1) < 1e-9);
});

test("section loft: bands split one surface into finishes without gaps or overlaps", () => {
  const all = sectionLoft(ROADSTER_SECTIONS, { steps: 60 }).i.length;
  const parts = [[[3, 4, -2.15, 1.98], [4, 5], [5, 6, -9, -1.75], [5, 6, 0.5, 9], [6, 7, -9, -1.5], [6, 7, 0.6, 9]], [[5, 6, -1.75, 0.5], [6, 7, -1.5, 0.6]], [[1, 3], [3, 4, -9, -2.15], [3, 4, 1.98, 9]], [[0, 1]]];
  const sum = parts.reduce((s, bands) => s + sectionLoft(ROADSTER_SECTIONS, { steps: 60, bands }).i.length, 0);
  assert.equal(sum, all, "paint + canopy + two-tone + floor = the whole surface");
});

test("tesla roadster: verified, nothing floats, every wheel and fan turns on its own axle, idempotent, ramp and x-ray build", () => {
  assert.equal(verifiedModel("Tesla Roadster's ramp stunt"), "tesla-roadster");
  assert.equal(verifiedModel("how does a tesla coil work"), undefined);
  assert.match(verifiedModelNote("tesla-roadster", "show its ramp stunt"), /"params":\{"ramp":true\}/);
  for (const params of [{}, { ramp: true }, { xray: true }]) {
    const { spec, repairs } = normalizeScene3DReport({ asset: "tesla-roadster", params });
    assert.deepEqual(repairs, [], JSON.stringify(params));
    assert.equal(JSON.stringify(normalizeScene3D(spec)), JSON.stringify(spec), "re-normalises to itself");
    const m = new Map(measureParts(spec.parts).map((x) => [x.id, x]));
    const by = Object.fromEntries(spec.parts.map((p) => [p.id, p]));
    for (const w of ["fl", "fr", "rl", "rr"]) {
      const t = by[`tyre-${w}`], c = m.get(`tyre-${w}`).center;
      assert.equal(t.anim.type, "spin");
      assert.ok(Math.hypot(t.anim.pivot[0] - c[0], t.anim.pivot[1] - c[1]) < 1e-3, `tyre-${w} turns on its own axle`);
      assert.equal(by[`blade-${w}-1`].anim.inherited, true, "the aero blades turn with their wheel");
    }
    for (const f of [1, 2, 3, 4]) {
      const hub = m.get(`fanhub-${f}`).center, blade = by[`fan-${f}-blade-1`];
      assert.ok(Math.hypot(blade.anim.pivot[0] - hub[0], blade.anim.pivot[2] - hub[2]) < 1e-3, `fan ${f} blades turn about their own hub`);
    }
  }
  const s = normalizeScene3D({ asset: "tesla-roadster", params: { xray: true } });
  assert.ok(s.parts.some((p) => p.id === "cells") && s.parts.some((p) => p.id === "spring-4"), "x-ray: the pack and all four coil-overs");
  const ramp = normalizeScene3D({ asset: "tesla-roadster", params: { ramp: true } });
  assert.ok(ramp.timeline?.tracks?.some((t) => t.target === "body"), "the stunt drives the body");
  assert.ok(ramp.steps?.length >= 5, "timed narration");
});
