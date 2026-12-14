import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeScene3D, inspectScene } from "../dist/index.js";

const hidden = (spec) => inspectScene(normalizeScene3D(spec)).issues.filter((i) => i.rule === "hidden-label");

test("a labelled part inside a scaled solid is found: the container is tested in its own units, scale divided out", () => {
  // a ball of radius 1 stretched to 2.7 x 1.2 x 2.1: a head at x = 1.5 is inside the stretched shell, outside the unscaled ball
  const shell = { id: "shell", type: "sdf", sdf: { prim: "sphere", r: 1 }, scale: [1.35, 0.6, 1.05], pos: [0, 0.5, 0], group: "shell", label: "Shell" };
  const head = { id: "head", type: "sphere", size: [0.2], pos: [1.0, 0.5, 0], group: "head", label: "Head" };
  const found = hidden({ parts: [shell, head] });
  assert.ok(found.some((i) => /head/.test(i.message)), JSON.stringify(found));
  const out = hidden({ parts: [shell, { ...head, pos: [1.6, 0.5, 0] }] });
  assert.deepEqual(out, [], "a head that reaches out of the shell shows");
});

test("a covered part that moves in place is judged at rest; a part that travels is not judged", () => {
  const box = { id: "case", type: "box", size: [2, 2, 2], pos: [0, 1, 0], group: "case" };
  const swing = { id: "gear", type: "cylinder", size: [0.3, 0.3, 0.1], pos: [0, 1, 0], group: "gear", label: "Gear", anim: { type: "swing", amp: 10, pivot: [0, 1, 0], axis: [0, 0, 1] } };
  assert.ok(hidden({ parts: [box, swing] }).some((i) => /gear/.test(i.message)), "a swinging gear sealed in a box is hidden");
  const travel = { ...swing, anim: { type: "orbit", radius: 3, speed: 1 } };
  assert.deepEqual(hidden({ parts: [box, travel] }), [], "a part that travels out of the box is not judged at its start");
});
