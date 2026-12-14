import { test } from "node:test";
import assert from "node:assert/strict";
import { applyScenePatch, normalizeScene3D, describeScene } from "../dist/index.js";

const scene = () => normalizeScene3D({ parts: [
  { id: "base", type: "box", size: [2, 0.2, 2], pos: [0, 0.1, 0] },
  { id: "post", type: "cylinder", size: [0.1, 0.1, 1], parent: "base", pos: [0, 0.6, 0], rot: [0, 0, 10] },
  { id: "bar", type: "cylinder", size: [0.05, 0.05, 1], span: ["@post.top", [0.8, 1.2, 0]] },
  { id: "bead", type: "sphere", size: [0.1, 0.1, 0.1], pos: [0.9, 0.3, 0] },
], ops: [{ op: "radial", of: "bead", count: 4, radius: 0.9 }] });

const graphPart = (spec, id) => (spec.graph?.parts ?? spec.parts).find((p) => p.id === id);

test("update: null removes a field, as in a JSON merge patch", () => {
  const r = applyScenePatch(scene(), [{ op: "update", id: "post", set: { rot: null } }]);
  assert.equal(r.report[0].ok, true, r.report[0].message);
  assert.equal(graphPart(r.spec, "post").rot, undefined);
});

test("update: one orientation per part, the field set replaces the others of its kind", () => {
  const r = applyScenePatch(scene(), [{ op: "update", id: "post", set: { axis: [1, 0, 0] } }]);
  assert.equal(r.report[0].ok, true, r.report[0].message);
  const post = graphPart(r.spec, "post");
  assert.deepEqual(post.axis, [1, 0, 0]); assert.equal(post.rot, undefined, "the old rot no longer competes with the new axis");
  assert.deepEqual(post.pos, [0, 0.6, 0], "placement is untouched by an orientation change");
});

test("update: one placement per part, a new pos replaces an anchor or span", () => {
  const r = applyScenePatch(scene(), [{ op: "update", id: "bar", set: { pos: [0, 1.5, 0], rot: [0, 0, 90] } }]);
  assert.equal(r.report[0].ok, true, r.report[0].message);
  const bar = graphPart(r.spec, "bar");
  assert.equal(bar.span, undefined); assert.deepEqual(bar.rot, [0, 0, 90]);
});

test("update: turning a spanned part another way without placing it says how", () => {
  const r = applyScenePatch(scene(), [{ op: "update", id: "bar", set: { rot: [0, 0, 90] } }]);
  assert.equal(r.report[0].ok, false);
  assert.match(r.report[0].message, /placed and turned by "span".*give its placement too/);
});

test("update: \"space\" is a scene property and the message says what a part's pos means", () => {
  const r = applyScenePatch(scene(), [{ op: "update", id: "post", set: { space: "world", pos: [1, 1, 1] } }]);
  assert.equal(r.report[0].ok, false);
  assert.match(r.report[0].message, /belongs to the whole scene.*parent's frame/);
});

test("missing nodes: the message names the missing field, or the op that makes a copy", () => {
  const s = scene();
  const r = applyScenePatch(s, [
    { op: "delete", of: "bead" },
    { op: "update", id: "bead-2", set: { color: "#ff0000" } },
    { op: "delete", ids: ["nope"] },
  ]);
  assert.deepEqual(r.report.map((x) => x.ok), [false, false, false]);
  assert.match(r.report[0].message, /name the node with "id".*"of" is for op\.\* patches/);
  assert.ok(s.parts.some((p) => p.id === "bead-2"), "the copy exists in the built scene");
  assert.match(r.report[1].message, /"bead-2" is a copy made by op #0 \(radial of "bead"\).*op\.update.*op\.remove/);
  assert.match(r.report[2].message, /no node "nope"/);
  assert.doesNotMatch(r.report.map((x) => x.message).join(" "), /no node ""/);
});

test("add asset: a point goes in pos, at is only an anchor", () => {
  const bad = applyScenePatch(normalizeScene3D({ asset: "bicycle" }), [{ op: "add", asset: "person", at: [1, 0, 0] }]);
  assert.equal(bad.report[0].ok, false);
  assert.match(bad.report[0].message, /"pos":\[x,y,z\]/);
  const ok = applyScenePatch(normalizeScene3D({ asset: "bicycle" }), [{ op: "add", asset: "person", pos: [1, 0, 0] }]);
  assert.equal(ok.report[0].ok, true, ok.report[0].message);
});

test("describeScene shows placement as written, in its parent's frame, beside the world measurement", () => {
  const d = describeScene(scene());
  assert.match(d, /post · .*pos \[0,0\.6,0\] in base.*rot \[0,0,10\].*world (len|centre)/);
  assert.match(d, /bar · .*span \["@post\.top",\[0\.8,1\.2,0\]\]/);
  assert.match(d, /base · .*pos \[0,0\.1,0\] in scene/);
});

test("scene space: children written as scene positions are read that way once, on the author's declaration only", async () => {
  const { inspectScene, measureScene } = await import("../dist/index.js");
  // a builder wrote scene positions under a parent and did not say so: each child is offset twice
  const wrote = normalizeScene3D({ parts: [
    { id: "table", type: "box", size: [2, 0.1, 1], pos: [0, 1, 0] },
    { id: "leg", type: "cylinder", size: [0.05, 0.05, 1], parent: "table", pos: [0.9, 0.5, 0.4] },
    { id: "cup", type: "cylinder", size: [0.1, 0.1, 0.2], parent: "table", pos: [0.3, 1.15, 0] },
  ] });
  assert.ok(inspectScene(wrote).issues.some((i) => i.rule === "detached-child"), "read as offsets, the children float");
  assert.match(inspectScene(wrote).issues.find((i) => i.rule === "detached-child").message, /\{"op":"scene","set":\{"space":"world"\}\}/);
  const r = applyScenePatch(wrote, [{ op: "scene", set: { space: "world" } }]);
  assert.equal(r.report[0].ok, true, r.report[0].message);
  const at = Object.fromEntries(measureScene(r.spec).map((m) => [m.id, m.center.map((v) => +v.toFixed(3))]));
  assert.deepEqual(at.leg, [0.9, 0.5, 0.4]); assert.deepEqual(at.cup, [0.3, 1.15, 0]);
  assert.equal(r.spec.graph.parts.find((p) => p.id === "cup").parent, "table", "the hierarchy is kept, stored parent-local");
  assert.deepEqual(inspectScene(r.spec).issues.filter((i) => i.rule === "detached-child"), []);
  const flat = applyScenePatch(normalizeScene3D({ parts: [{ id: "a", type: "box", pos: [0, 1, 0] }] }), [{ op: "scene", set: { space: "world" } }]);
  assert.equal(flat.report[0].ok, false); assert.match(flat.report[0].message, /no part has a parent/);
  const local = applyScenePatch(wrote, [{ op: "scene", set: { space: "local" } }]);
  assert.equal(local.report[0].ok, false); assert.match(local.report[0].message, /always read parent-local/);
});

test("world authoring leaves a part oriented by axis as written: no rotation is added beside it, nothing is reported", async () => {
  const { normalizeScene3DReport, measureScene } = await import("../dist/index.js");
  const parts = [
    { id: "body", type: "box", size: [2, 1, 1], pos: [0, 1, 0], rot: [0, 30, 0] },
    { id: "dial", type: "cylinder", size: [0.4, 0.4, 0.1], parent: "body", axis: "z", pos: [0.2, 1.2, 0.6] },
  ];
  const r = normalizeScene3DReport({ space: "world", parts });
  assert.deepEqual(r.repairs.filter((x) => x.kind === "lost").map((x) => x.message), []);
  const dial = measureScene(r.spec).find((m) => m.id === "dial");
  assert.deepEqual(dial.center.map((v) => +v.toFixed(3)), [0.2, 1.2, 0.6], "placed where written");
  assert.deepEqual(dial.axis.map((v) => Math.abs(+v.toFixed(3))), [0, 0, 1], "its axis is the world z it states");
  const patched = applyScenePatch(normalizeScene3D({ parts }), [{ op: "scene", set: { space: "world" } }]);
  assert.equal(patched.report[0].ok, true, patched.report.map((x) => x.message).join("; "));
});
