import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeScene3D, inspectScene } from "../dist/index.js";

const pokes = (spec) => inspectScene(normalizeScene3D(spec)).issues.filter((i) => i.rule === "pokes-through");

test("a solid lathe is not a tube: a cap, a door and windows on a tapered tower are not poking through anything", () => {
  // closed on the axis at both ends, so the profile bounds a solid; its radii (1.3 down to 0.92) are close, which used to read as a thin wall
  const tower = { id: "tower", group: "tower", type: "lathe", points: [[0, 0], [1.3, 0], [1.26, 0.18], [0.96, 3.6], [0.92, 3.7], [0, 3.7]] };
  const plinth = { id: "plinth", group: "tower", type: "cylinder", size: [1.36, 1.4, 0.22], pos: [0, 0.11, 0] };
  const cap = { id: "cap", type: "lathe", points: [[0, 0], [1.08, 0], [1.02, 0.35], [0.76, 0.8], [0.4, 1.05], [0, 1.14]], pos: [0, 3.66, 0] };
  const window = { id: "window", type: "box", size: [0.34, 0.44, 0.1], pos: [0, 2.15, 1.07] };
  assert.deepEqual(pokes({ parts: [tower, plinth, cap, window] }), []);
});

test("a part in a cup's hollow is judged by its own surface, not its box corners", () => {
  // closed on the axis but folded back down inside: between radius 1.12 and 1.2 is wall, inside 1.12 is air
  const cup = { id: "cup", type: "lathe", points: [[0, 0], [1.1, 0], [1.2, 0.1], [1.2, 2.2], [1.12, 2.2], [1.12, 0.15], [0, 0.15]] };
  // a round core of radius 1: its box corners reach 1.41, past the wall, but the core itself stays inside
  const core = { id: "coffee", type: "cylinder", size: [1, 1, 1.5], pos: [0, 1, 0] };
  assert.deepEqual(pokes({ parts: [cup, core] }), []);
  // a stirrer 3 long lying across the cup really does go through the wall on both sides
  const stirrer = { id: "stirrer", type: "box", size: [3, 0.08, 0.08], pos: [0, 1.5, 0] };
  const found = pokes({ parts: [cup, stirrer] });
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.match(found[0].message, /stirrer pokes through the wall of cup \(reaching radius 1\.50; the wall is at 1\.20 there\)/);
});

test("the wall is read at the height of the part: a glass chimney is narrow at its top", () => {
  // open at both ends, so the profile is a sheet with air inside at every height; radii 0.45 to 0.6 make it a thin-walled container
  const chimney = { id: "chimney", type: "lathe", points: [[0.5, 0], [0.6, 1], [0.45, 2.4]] };
  const stem = (r) => ({ id: "wick", type: "cylinder", size: [r, r, 0.3], pos: [0, 2.2, 0] });
  // at y 2.05 to 2.35 the chimney is about 0.46 to 0.5 wide: a part of radius 0.7 sticks out there, one of 0.3 does not
  assert.equal(pokes({ parts: [chimney, stem(0.7)] }).length, 1);
  assert.deepEqual(pokes({ parts: [chimney, stem(0.3)] }), []);
});

test("a body is not a container: fins through an open-ended hull and ribs under a canopy are fitted, not poking", () => {
  const hull = { id: "hull", type: "lathe", points: [[0.2, 0], [0.9, 1], [0.9, 5], [0.2, 6]], axis: "x" };
  const planes = { id: "bow-planes", type: "box", size: [0.4, 0.05, 3], pos: [1, 0, 0] };
  assert.deepEqual(pokes({ parts: [hull, planes] }), []);
});

test("a surface that crosses a thin wall between two of its vertices is still found", () => {
  // a balloon envelope whose base flares from radius 0.55 to 1.15 between two profile points, through a mouth ring 0.3 tall
  const envelope = { id: "envelope", type: "lathe", points: [[0, 0], [0.55, 0.05], [1.15, 0.35], [2.3, 2.6], [0, 4.8]], pos: [0, 3.2, 0] };
  const mouth = { id: "mouth", type: "lathe", points: [[0.5, 0], [0.62, 0.02], [0.66, 0.18], [0.6, 0.3], [0.5, 0.3]], pos: [0, 3.2, 0] };
  const found = pokes({ parts: [envelope, mouth] });
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.match(found[0].message, /^envelope pokes through the wall of mouth/);
  // hung below the envelope, the mouth is clear
  assert.deepEqual(pokes({ parts: [envelope, { ...mouth, pos: [0, 2.85, 0] }] }), []);
});
