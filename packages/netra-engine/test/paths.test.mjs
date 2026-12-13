// Paths, ribbons and path tracks: one path syntax (points + arcs) for bands you can ride and for motion along a curve.
import test from "node:test";
import assert from "node:assert/strict";
import { expandPath, normalizeScene3D, inspectScene } from "../dist/index.js";

const near = (a, b, eps = 1e-3) => a.every((v, i) => Math.abs(v - b[i]) < eps);

test("path syntax: points and arcs expand in order; arcs follow the documented axis conventions", () => {
  const p = expandPath([[-4, 0, 0], [0, 0, 0], { arc: { center: [0, 3, 0], radius: 3, from: -90, to: 90, axis: "z" } }]);
  assert.ok(near(p[0], [-4, 0, 0]));
  assert.ok(near(p[1], [0, 0, 0]), "the arc's first point equals the previous point, so it is not duplicated");
  assert.ok(near(p.at(-1), [0, 6, 0]), "axis z: 90 degrees is +y");
  assert.ok(p.every((q) => q.length === 3));
  assert.ok(near(expandPath([{ arc: { center: [0, 0, 0], radius: 1, from: 0, to: 90, axis: "x" } }]).at(-1), [0, 0, 1]), "axis x: 0 = +y, 90 = +z");
  assert.ok(near(expandPath([{ arc: { center: [0, 0, 0], radius: 1, from: 0, to: 90, axis: "y" } }]).at(-1), [1, 0, 0]), "axis y: 0 = +z, 90 = +x");
  assert.ok(expandPath([{ arc: { center: [0, 0, 0], radius: 1, from: 0, to: 3600 } }]).length <= 96, "bounded");
  assert.deepEqual(expandPath("nonsense"), []);
});

test("ribbon parts and path tracks normalise; @ids and bad values are cleaned", () => {
  const s = normalizeScene3D({
    parts: [
      { id: "ramp", type: "ribbon", size: [3, 0.2], points: [[-6, 0, 0], [0, 0, 0], { arc: { center: [0, 3, 0], radius: 3, from: -90, to: 150, axis: "z" } }] },
      { id: "car", type: "box", size: [2, 0.6, 1], pos: [-5, 0.4, 0] },
    ],
    timeline: { duration: 8, tracks: [{ target: "car", path: "@Ramp", ride: 0.4, forward: "x", faceUntil: 0.9, keys: [{ t: 0, along: 0 }, { t: 6, along: 1, ease: "in" }, { t: 7, rot: [180, 0, 0] }] }] },
  });
  const ramp = s.parts.find((p) => p.id === "ramp");
  assert.equal(ramp.type, "ribbon");
  assert.ok(ramp.points.length > 20);
  const tr = s.timeline.tracks[0];
  assert.equal(tr.path, "@ramp");
  assert.equal(tr.ride, 0.4);
  assert.equal(tr.faceUntil, 0.9);
  assert.equal(tr.keys[1].along, 1);
  const bad = normalizeScene3D({ parts: [{ id: "a", type: "box" }], timeline: { tracks: [{ target: "a", path: "@@!", keys: [{ t: 0, along: 7 }] }] } });
  assert.equal(bad.timeline.tracks[0].path, undefined, "not a valid reference");
  assert.equal(bad.timeline.tracks[0].keys[0].along, 1, "clamped to 0..1");
  const insp = inspectScene({ parts: [{ id: "ramp", type: "ribbon", size: [3, 0.2], points: [[0, 0, 0], [10, 0, 0]] }] });
  const b = insp.parts[0].bounds;
  assert.ok(b && b[1][0] - b[0][0] > 9, "a ribbon is measured from its path: " + JSON.stringify(b));
});

test("tracks: two tracks on one part are merged into one (a path ride plus a separate fall and roll), and the merge is reported", async () => {
  const { normalizeScene3DReport } = await import("../dist/index.js");
  const r = normalizeScene3DReport({ parts: [{ id: "ramp", type: "ribbon", points: [[0, 0, 0], [5, 0, 0]] }, { id: "car", type: "box" }], timeline: { tracks: [{ target: "car", path: "@ramp", keys: [{ t: 0, along: 0 }, { t: 4, along: 1 }] }, { target: "car", keys: [{ t: 4, rot: [0, 0, 0] }, { t: 6, rot: [180, 0, 0], pos: [0, -2, 0] }] }] } });
  const tracks = r.spec.timeline.tracks;
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].path, "@ramp");
  assert.deepEqual(tracks[0].keys.map((k) => k.t), [0, 4, 4, 6]);
  assert.ok(r.repairs.some((x) => x.kind === "fixed" && /merged into one/.test(x.message)));
});

test("rigs: parts sitting on a moving vehicle without a parent are attached to it; the ramp it drives on is not; exact duplicates go", async () => {
  const { normalizeScene3DReport } = await import("../dist/index.js");
  const r = normalizeScene3DReport({
    parts: [
      { id: "ramp", type: "ribbon", size: [3, 0.2], points: [[-8, 0, 0], [8, 0, 0]] },
      { id: "floor", type: "box", size: [30, 0.2, 10], pos: [0, -0.2, 0] },
      { id: "body", type: "box", group: "car", size: [4, 0.6, 1.9], pos: [0, 0.7, 0] },
      { id: "wheel", type: "cylinder", group: "wheels", size: [0.4, 0.4, 0.25], axis: "z", pos: [1.3, 0.4, 0.95] },
      { id: "wheel-b", type: "cylinder", group: "wheels", size: [0.4, 0.4, 0.25], axis: "z", pos: [1.3, 0.4, 0.95] },
      { id: "fan", type: "cylinder", size: [0.3, 0.3, 0.1], pos: [-1.6, 1.05, 0], anim: { type: "spin", axis: "y" } },
      { id: "tree", type: "cone", size: [0.6, 2], pos: [6, 1, 3] },
      { id: "plume", type: "cone", size: [0.3, 1], pos: [-2.3, 0.5, 0] },
    ],
    timeline: { duration: 6, tracks: [{ target: "car", keys: [{ t: 0, pos: [0, 0, 0] }, { t: 6, pos: [6, 0, 0] }] }, { target: "plume", keys: [{ t: 0, opacity: 0 }, { t: 3, opacity: 1 }] }] },
  });
  const by = Object.fromEntries(r.spec.parts.map((p) => [p.id, p]));
  assert.equal(by.wheel.parent, "body", "the wheel rides with the car");
  assert.equal(by.fan.parent, "body", "a spinning fan on the car still rides with it (its own spin stays)");
  assert.equal(by.plume.parent, "body", "a part that is only faded still rides along");
  assert.equal(by.ramp.parent, undefined, "the ramp under it is not picked up");
  assert.equal(by.floor.parent, undefined, "the ground is bigger than the car: never picked up");
  assert.equal(by.tree.parent, undefined, "scenery away from the car stays put");
  assert.equal(by["wheel-b"], undefined, "an exact duplicate of a part is removed");
  assert.ok(r.repairs.some((x) => /sat on the moving "car"/.test(x.message)) && r.repairs.some((x) => /landed exactly on existing parts/.test(x.message)));
  const tracked = normalizeScene3DReport({ parts: [{ id: "spark-1", type: "sphere", size: [0.05] }, { id: "spark-2", type: "sphere", size: [0.05] }], timeline: { tracks: [{ target: "spark-1", keys: [{ t: 0, pos: [0, 0, 0] }, { t: 1, pos: [1, 1, 0] }] }, { target: "spark-2", keys: [{ t: 0, pos: [0, 0, 0] }, { t: 1, pos: [-1, 1, 0] }] }] } });
  assert.equal(tracked.spec.parts.length, 2, "identical parts with their own tracks are kept");
});

test("paths: a chain of pieces (entry ribbon, a torus loop, an exit) becomes one continuous ride; bare names work", async () => {
  const { normalizeScene3DReport } = await import("../dist/index.js");
  const r = normalizeScene3DReport({ parts: [{ id: "entry", type: "ribbon", size: [0.5, 0.09], points: [[-8, 0, 0], [0, 0, 0]] }, { id: "loop", type: "torus", size: [3, 0.09], pos: [0, 3, 0] }, { id: "exit", type: "ribbon", size: [0.5, 0.09], points: [[0, 0, 0], [8, 0, 0]] }, { id: "car", type: "box", size: [0.9, 0.3, 0.5], pos: [-8, 0.2, 0] }], timeline: { tracks: [{ target: "car", path: ["@entry", "loop", "@exit"], keys: [{ t: 0, along: 0 }, { t: 8, along: 1 }] }] } });
  const p = r.spec.timeline.tracks[0].path;
  assert.ok(Array.isArray(p) && p.length > 40);
  assert.deepEqual(p[0], [-8, 0, 0]);
  assert.deepEqual(p.at(-1), [8, 0, 0]);
  assert.ok(Math.abs(Math.max(...p.map((v) => v[1])) - 6) < 0.05, "it goes over the top of the loop");
  assert.ok(r.repairs.some((x) => /one continuous path/.test(x.message)));
  const bare = normalizeScene3DReport({ parts: [{ id: "track", type: "ribbon", points: [[0, 0, 0], [5, 0, 0]] }, { id: "cart", type: "box" }], timeline: { tracks: [{ target: "cart", path: "track", keys: [{ t: 0, along: 0 }, { t: 2, along: 1 }] }] } });
  assert.equal(bare.spec.timeline.tracks[0].path, "@track", "a bare name means ride that part");
});
