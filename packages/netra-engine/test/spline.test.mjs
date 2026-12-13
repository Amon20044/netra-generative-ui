import test from "node:test";
import assert from "node:assert/strict";
import { splinePart, refineSplinePoints, splineReport } from "../dist/geometry/index.js";
import { createSceneTools } from "../dist/tools/index.js";

const jagged = [[0, 0, 0], [2, 0, 0.6], [4, 0, -0.5], [6, 0, 0.7], [8, 0, -0.4], [10, 0, 0]];

test("smoothing evens out jitter, keeps endpoints and size, and stays editable", () => {
  const out = refineSplinePoints(jagged, { smooth: 0.8 });
  assert.ok(out.length >= jagged.length && out.length <= 40);
  assert.deepEqual(out[0], [0, 0, 0]);
  assert.deepEqual(out.at(-1), [10, 0, 0]);
  const wobble = (pts) => Math.max(...pts.map((p) => Math.abs(p[2])));
  assert.ok(wobble(out) < wobble(jagged) * 0.6, `wobble ${wobble(out)}`);
  // Taubin smoothing does not shrink the path: the span stays about the same.
  assert.ok(Math.abs(out.at(-1)[0] - out[0][0] - 10) < 1e-6);
  // Even spacing: the longest gap is close to the shortest.
  const gaps = out.slice(1).map((p, i) => Math.hypot(p[0] - out[i][0], p[1] - out[i][1], p[2] - out[i][2]));
  assert.ok(Math.max(...gaps) / Math.min(...gaps) < 1.35, gaps.join(","));
  assert.deepEqual(refineSplinePoints(jagged, {}), jagged, "no options, no change");
});

test("closed loops end where they start; grade limits ease steep roads", () => {
  const ring = refineSplinePoints([[0, 0, 0], [5, 0, 0], [5, 0, 5], [0, 0, 5]], { closed: true });
  assert.deepEqual(ring[0], ring.at(-1));
  assert.ok(ring.length <= 40);
  const hill = [[0, 0, 0], [5, 3, 0], [10, 0, 0]];
  assert.ok(splineReport(hill).maxGrade > 0.5);
  const eased = refineSplinePoints(hill, { maxGrade: 0.08 });
  for (let i = 1; i < eased.length; i++) {
    const run = Math.hypot(eased[i][0] - eased[i - 1][0], eased[i][2] - eased[i - 1][2]);
    assert.ok(Math.abs(eased[i][1] - eased[i - 1][1]) <= 0.08 * run + 1e-3, `segment ${i}`);
  }
  const report = splineReport(ring, true);
  assert.ok(report.length > 15 && report.minTurnRadius > 0.5, JSON.stringify(report));
  assert.throws(() => refineSplinePoints(jagged, { smooth: 2 }), /smooth/);
  assert.throws(() => refineSplinePoints(jagged, { maxGrade: 0 }), /maxGrade/);
  // A loop with fewer than 3 points quietly stays open in splinePart (so points can still be removed in Studio).
  assert.equal(splinePart({ id: "r", kind: "road", width: 1, points: [[0, 0, 0], [1, 0, 0]], closed: true }).points.length, 2);
});

test("scene_spline builds a smoothed road and reports its grade and turn radius", () => {
  const tools = createSceneTools();
  const made = tools.call("scene_create", { scene: { parts: [{ id: "ground", type: "box", role: "ground", size: [30, 0.2, 30] }] } });
  assert.equal(made.ok, true, made.error);
  const r = tools.call("scene_spline", { revision: made.revision, id: "road", kind: "road", width: 2, points: jagged, smooth: 0.6, maxGrade: 0.06 });
  assert.equal(r.ok, true, r.error);
  assert.ok(r.spline.length > 10 && r.spline.maxGrade <= 0.061, JSON.stringify(r.spline));
  const road = tools.snapshot.parts.find((p) => p.id === "road");
  assert.equal(road.type, "ribbon");
  assert.ok(road.points.length >= jagged.length);
});
