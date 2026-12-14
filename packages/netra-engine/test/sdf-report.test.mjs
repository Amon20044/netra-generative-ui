import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeScene3DReport, sanitizeSdf } from "../dist/index.js";

const lost = (sdf) => normalizeScene3DReport({ parts: [{ id: "p", type: "sdf", sdf }] }).repairs.filter((r) => r.kind === "lost").map((r) => r.message);

test("an SDF field the engine does not read is reported, never dropped quietly", () => {
  const m = lost({ prim: "ellipsoid", r: [2.2, 1.7, 2.2], mods: [{ mod: "translate", by: [0, 1, 0] }] });
  assert.ok(m.some((x) => /ellipsoid: "r" is not one of its fields \(radii \[x,y,z\], size \[x,y,z\]\)/.test(x)), m.join("\n"));
  assert.ok(m.some((x) => /"mods" is not one of its fields.*a modifier wraps the node it changes/.test(x)), "a nested value says how nodes nest");
  assert.ok(m.some((x) => /no "radii" or "size", so its default was drawn/.test(x)), "a missing size says the default was drawn");
});

test("mistyped, clamped and missing values are reported; a well-formed tree reports nothing", () => {
  assert.ok(lost({ prim: "sphere", r: "big" }).some((x) => /"r" must be a number/.test(x)));
  assert.ok(lost({ prim: "sphere", r: 5000 }).some((x) => /"r" 5000 is out of range, 1000 was used/.test(x)));
  assert.ok(lost({ mod: "translate", by: [0, 1, 0], of: [{ prim: "sphere", r: 1 }, { prim: "box", size: [1, 1, 1] }] }).some((x) => /only the first of 2/.test(x)));
  assert.ok(lost({ op: "glue", of: [{ prim: "sphere", r: 1 }] }).some((x) => /its sdf tree is not valid.*unknown sdf op "glue"/.test(x)));
  assert.ok(lost({ op: "union", of: [{ prim: "sphere", r: 1 }, { prim: "blob", r: 1 }] }).some((x) => /unknown primitive "blob"/.test(x)), "a dropped child says why");
  assert.deepEqual(lost({ op: "smooth-union", k: 0.2, of: [{ prim: "ellipsoid", radii: [1, 0.5, 1] }, { mod: "translate", by: [0, 1, 0], of: { prim: "cylinder", r: 0.2, h: 1 } }] }), []);
});

test("the cleaner itself is unchanged for callers that do not ask for notes", () => {
  assert.deepEqual(sanitizeSdf({ prim: "sphere", r: 1, junk: 2 }), { prim: "sphere", r: 1 });
});
