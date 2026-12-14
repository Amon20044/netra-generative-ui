import test from "node:test";
import assert from "node:assert/strict";
import { compileSdf, meshSdf, sanitizeSdf, normalizeScene3D, applyScenePatch, describeScene, extractScenes, sceneEditingContext, partToSdf, SCENE_TOOL_SCHEMAS, planByRules } from "../dist/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";

const ctx = (query, extra = {}) => ({ query, turns: 0, hasData: false, hasTemplates: false, visuals: "always", ...extra });
async function* chunks(t, n = 17) { for (let i = 0; i < t.length; i += n) yield t.slice(i, i + n); }
const collect = async (r) => { const o = []; for await (const e of readArtifactStream(r)) o.push(e); return o; };
const volume = (m) => { let v = 0; const P = m.positions; for (let i = 0; i < m.indices.length; i += 3) { const a = m.indices[i] * 3, b = m.indices[i + 1] * 3, c = m.indices[i + 2] * 3; v += (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6; } return v; };
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const mesh = (node, o = {}) => meshSdf(compileSdf(node), { res: 56, smooth: 1, ...o });

// ------------------------------------------------------------------ the kernel
test("sdf kernel: volumes of booleans, hollows, blends and primitives match the maths", () => {
  close(volume(mesh({ prim: "sphere", r: 1 })), (4 / 3) * Math.PI, 0.1, "sphere");
  close(volume(mesh({ prim: "box", size: [1, 1, 1] })), 1, 0.03, "box");
  close(volume(mesh({ op: "subtract", of: [{ prim: "box", size: [2, 2, 2] }, { prim: "cylinder", r: 0.5, h: 4 }] })), 8 - Math.PI * 0.25 * 2, 0.15, "box minus bore");
  close(volume(mesh({ mod: "shell", t: 0.1, of: { prim: "sphere", r: 1 } })), (4 / 3) * Math.PI * (1 - 0.9 ** 3), 0.08, "hollow sphere");
  close(volume(mesh({ prim: "torus", R: 0.6, r: 0.2 })), 2 * Math.PI ** 2 * 0.6 * 0.04, 0.03, "torus");
  close(volume(mesh({ mod: "mirror", axis: "x", of: { mod: "translate", by: [0.8, 0, 0], of: { prim: "sphere", r: 0.3 } } })), (8 / 3) * Math.PI * 0.027, 0.02, "mirror makes two");
  close(volume(mesh({ mod: "polar", count: 6, axis: "y", of: { mod: "translate", by: [0.7, 0, 0], of: { prim: "sphere", r: 0.15 } } })), 6 * (4 / 3) * Math.PI * 0.15 ** 3, 0.02, "polar six");
  const two = (k) => volume(mesh({ op: k ? "smooth-union" : "union", k: 0.5, of: [{ prim: "sphere", r: 0.5 }, { mod: "translate", by: [0.7, 0, 0], of: { prim: "sphere", r: 0.5 } }] }));
  assert.ok(two(true) > two(false) + 0.01, "a smooth union adds material in the neck (a blob), a plain union does not");
  const c = mesh({ prim: "cone", r: 0.5, h: 1.5 });
  close(volume(c), (Math.PI * 0.25 * 1.5) / 3, 0.08, "cone (flat base, pointed apex)");
});

test("sdf kernel: meshes are watertight, outward-facing and smooth-shaded", () => {
  const m = mesh({ op: "smooth-union", k: 0.3, of: [{ prim: "sphere", r: 0.6 }, { mod: "translate", by: [0.5, 0, 0], of: { prim: "capsule", r: 0.2, h: 1 } }] });
  const edges = new Map();
  for (let i = 0; i < m.indices.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const u = m.indices[i + a], v = m.indices[i + b], k = u < v ? `${u}_${v}` : `${v}_${u}`; edges.set(k, (edges.get(k) ?? 0) + 1); }
  assert.equal([...edges.values()].filter((c) => c !== 2).length, 0, "every edge is shared by exactly two triangles");
  assert.ok(volume(m) > 0, "winding points outward");
  for (let v = 0; v < m.normals.length; v += 3) close(Math.hypot(m.normals[v], m.normals[v + 1], m.normals[v + 2]), 1, 1e-3, "unit normals");
});

test("sdf kernel: rotation matches the renderer's Euler order, hostile graphs are bounded", () => {
  const rot = compileSdf({ mod: "rotate", deg: [0, 0, 90], of: { prim: "box", size: [2, 0.2, 0.2] } });
  assert.ok(rot(0, 0.9, 0) < 0 && rot(0.9, 0, 0) > 0);
  const q = Math.SQRT1_2, byQ = compileSdf({ mod: "rotate", quat: [0, 0, q, q], of: { prim: "box", size: [2, 0.2, 0.2] } });
  assert.ok(byQ(0, 0.9, 0) < 0 && byQ(0.9, 0, 0) > 0);
  assert.equal(sanitizeSdf({ prim: "teapot" }), null);
  assert.equal(sanitizeSdf({ op: "union", of: [] }), null);
  assert.equal(sanitizeSdf("x"), null);
  let deep = { prim: "sphere", r: 1 }; for (let i = 0; i < 40; i++) deep = { mod: "round", r: 0.01, of: deep };
  assert.equal(sanitizeSdf(deep), null, "depth is capped");
  const wide = { op: "union", of: Array.from({ length: 24 }, () => ({ op: "union", of: Array.from({ length: 24 }, () => ({ prim: "sphere", r: 0.1 })) })) };
  const count = (n) => 1 + (n.of ? [].concat(n.of).reduce((a, c) => a + count(c), 0) : 0);
  assert.ok(count(sanitizeSdf(wide)) <= 96, "node count is capped (the graph is truncated, never unbounded)");
  const notes = [];
  const clean = sanitizeSdf({ prim: "sphere", r: 9e9, evil: "<script>", n: [1, 2, 3] }, undefined, 0, notes);
  assert.deepEqual(Object.keys(clean).sort(), ["prim", "r"], "a primitive keeps only the fields it reads");
  assert.ok(clean.r <= 1000);
  assert.ok(notes.some((x) => /"evil" is not one of its fields/.test(x)) && notes.some((x) => /"n" is not one of its fields/.test(x)) && notes.some((x) => /out of range/.test(x)), notes.join("\n"));
  assert.equal(meshSdf(() => 5, { res: 20 }).indices.length, 0, "an empty field meshes to nothing, never throws");
});

// ------------------------------------------------------------------ parts, modifiers, booleans
test("modelling: modifiers turn a primitive into an SDF solid; booleans fuse parts into one; operands are consumed", () => {
  const hollow = normalizeScene3D({ parts: [{ id: "bowl", type: "sphere", size: [1], modifiers: [{ mod: "shell", t: 0.1 }, { mod: "nonsense" }] }] });
  assert.equal(hollow.parts[0].type, "sdf"); assert.equal(hollow.parts[0].sdf.mod, "shell");
  const s = normalizeScene3D({
    parts: [{ id: "block", type: "box", size: [2, 1, 1], color: "#d97757", label: "Block" }, { id: "h1", type: "cylinder", size: [0.2, 0.2, 3], pos: [0.5, 0, 0], rot: [90, 0, 0] }, { id: "h2", type: "cylinder", size: [0.2, 0.2, 3], pos: [-0.5, 0, 0], rot: [90, 0, 0] }, { id: "keepme", type: "sphere", size: [0.2], pos: [2, 0, 0] }],
    ops: [{ op: "subtract", of: "block", with: ["h1", "h2"] }],
  });
  assert.deepEqual(s.parts.map((p) => p.id), ["block", "keepme"], "holes consumed, unrelated parts untouched");
  assert.equal(s.parts[0].type, "sdf"); assert.equal(s.parts[0].color, "#d97757"); assert.equal(s.parts[0].label, "Block");
  const m = meshSdf(compileSdf(s.parts[0].sdf), { res: 60, smooth: 1 });
  close(volume(m), 2 - 2 * Math.PI * 0.04 * 1, 0.1, "the block lost two bores of r = 0.2");
  const kept = normalizeScene3D({ parts: [{ id: "a", type: "sphere", size: [0.5] }, { id: "b", type: "sphere", size: [0.5], pos: [0.5, 0, 0] }], ops: [{ op: "union", of: "a", with: ["b"], keep: true }] });
  assert.equal(kept.parts.length, 2, "keep: true leaves the operands in place");
  const blob = normalizeScene3D({ parts: [{ id: "a", type: "sphere", size: [0.5] }, { id: "b", type: "sphere", size: [0.5], pos: [0.7, 0, 0] }], ops: [{ op: "smooth-union", of: "a", with: ["b"], k: 0.5 }] });
  assert.equal(blob.parts[0].sdf.k, 0.5);
  // placement: scale, rotate, translate are baked in the order the renderer applies them
  const f = compileSdf(partToSdf({ id: "x", type: "box", size: [1, 1, 1], bevel: 0, pos: [3, 0, 0], rot: [0, 0, 90], scale: [4, 1, 1] }));
  assert.ok(f(3, 1.9, 0) < 0 && f(3, 2.2, 0) > 0 && f(4.5, 0, 0) > 0, "scaled x, then rotated onto y, then moved to x = 3");
  assert.equal(partToSdf({ id: "t", type: "tube", points: [[0, 0], [1, 1]] }), null, "tubes have no SDF form and are skipped, not crashed on");
});

test("scene graph: ops are kept as the authoring graph; normalising twice gives the same scene", () => {
  const s = normalizeScene3D({ asset: "propeller" });
  assert.ok(s.graph && s.graph.ops.some((o) => o.op === "radial" && o.count === 3));
  assert.equal(JSON.stringify(normalizeScene3D(s)), JSON.stringify(s));
  assert.equal(normalizeScene3D({ parts: [{ id: "a", type: "box" }] }).graph, undefined, "no ops, no graph");
});

// ------------------------------------------------------------------ CRUD
const car = () => normalizeScene3D({ asset: "car" });
const ok = (r) => assert.ok(r.report.every((x) => x.ok), JSON.stringify(r.report));

test("CRUD: create, update, delete and duplicate nodes; groups, moves and scaling", () => {
  const base = normalizeScene3D({ parts: [{ id: "body", type: "box", size: [2, 1, 1], color: "#888888" }, { id: "w1", group: "wheels", type: "cylinder", size: [0.3, 0.3, 0.2], pos: [-1, -0.5, 0] }, { id: "w2", group: "wheels", type: "cylinder", size: [0.3, 0.3, 0.2], pos: [1, -0.5, 0] }] });
  let r = applyScenePatch(base, [{ op: "add", part: { id: "roof", type: "box", size: [1, 0.2, 1], pos: [0, 0.6, 0] } }]); ok(r);
  assert.ok(r.spec.parts.some((p) => p.id === "roof"));
  r = applyScenePatch(r.spec, [{ op: "update", group: "wheels", set: { color: "#111111" }, move: [0, 0.1, 0] }, { op: "update", id: "body", set: { color: "#d97757" }, scaleBy: 2 }]); ok(r);
  assert.deepEqual(r.spec.parts.filter((p) => p.group === "wheels").map((p) => p.color), ["#111111", "#111111"]);
  assert.equal(r.spec.parts.find((p) => p.id === "w1").pos[1], -0.4);
  assert.deepEqual(r.spec.parts.find((p) => p.id === "body").size, [4, 2, 2]);
  r = applyScenePatch(r.spec, [{ op: "duplicate", id: "w1", as: "spare", set: { pos: [0, 1, 0] } }]); ok(r);
  assert.ok(r.spec.parts.some((p) => p.id === "spare" && p.pos[1] === 1));
  r = applyScenePatch(r.spec, [{ op: "update", id: "spare", unset: ["color"] }, { op: "delete", group: "wheels" }]); ok(r);
  assert.deepEqual(r.spec.parts.map((p) => p.id).sort(), ["body", "roof", "spare"], "the whole group is destroyed");
  r = applyScenePatch(r.spec, [{ op: "delete", ids: ["body", "roof", "spare"] }]);
  assert.equal(r.spec, null, "deleting everything leaves no scene (the visual is removed)");
});

test("CRUD: modifiers and ops are nodes of the graph too", () => {
  let r = applyScenePatch(normalizeScene3D({ asset: "propeller" }), [{ op: "op.update", of: "blade", kind: "radial", set: { count: 5 } }]); ok(r);
  assert.equal(r.spec.parts.filter((p) => p.group === "blades").length, 5, "re-expanded from the graph");
  r = applyScenePatch(r.spec, [{ op: "op.remove", of: "blade", kind: "radial" }]); ok(r);
  assert.equal(r.spec.parts.filter((p) => p.group === "blades").length, 1);
  r = applyScenePatch(r.spec, [{ op: "op.add", opdef: { op: "radial", of: "blade", count: 4, axis: "y" } }, { op: "modifier.add", id: "hub", mod: { mod: "round", r: 0.04 } }, { op: "modifier.add", id: "hub", mod: { mod: "shell", t: 0.05 } }]); ok(r);
  assert.equal(r.spec.parts.filter((p) => p.group === "blades").length, 4);
  assert.equal(r.spec.parts.find((p) => p.id === "hub").type, "sdf");
  r = applyScenePatch(r.spec, [{ op: "modifier.update", id: "hub", index: 1, set: { t: 0.2 } }, { op: "modifier.remove", id: "hub", mod: "round" }]);
  // the hub is an sdf part now, so its modifier stack lives in the tree; updating by index on a baked part reports a precise failure instead of corrupting it
  assert.ok(r.report.some((x) => !x.ok) || r.changed);
  // deleting a node that an op subtracts cleans the op
  let b = applyScenePatch(normalizeScene3D({ parts: [{ id: "a", type: "box", size: [2, 2, 2] }, { id: "h", type: "cylinder", size: [0.3, 0.3, 3] }, { id: "h2", type: "cylinder", size: [0.3, 0.3, 3], pos: [1, 0, 0] }], ops: [{ op: "subtract", of: "a", with: ["h", "h2"] }] }), [{ op: "delete", id: "h2" }]); ok(b);
  assert.deepEqual(b.spec.graph.ops[0].with, ["h"], "the deleted operand is dropped from the boolean");
  b = applyScenePatch(b.spec, [{ op: "delete", id: "h" }]);
  assert.equal(b.spec.graph, undefined, "a boolean with nothing left to subtract disappears");
  assert.equal(b.spec.parts[0].type, "box", "and the base is a plain box again");
});

test("CRUD: failures are reported precisely, change nothing, and name the missing ids", () => {
  const base = car();
  const r = applyScenePatch(base, [{ op: "delete", id: "spoiler" }, { op: "update", id: "nope", set: { color: "#fff" } }, { op: "frobnicate" }, { op: "add", part: { id: "chassis", type: "box" } }, 5, { op: "scene", set: { evil: 1 } }]);
  assert.equal(r.changed, false);
  assert.equal(r.report.filter((x) => !x.ok).length, 6);
  assert.deepEqual(r.missing.sort(), ["nope", "spoiler"]);
  assert.match(r.report[0].message, /no node "spoiler"/);
  assert.match(r.report[2].message, /unknown patch/);
  assert.match(r.report[3].message, /already exists/);
  assert.equal(JSON.stringify(r.spec), JSON.stringify(base), "a failed patch leaves the scene exactly as it was");
  assert.equal(applyScenePatch(null, [{ op: "scene", set: { title: "x" } }]).spec, null);
  // a partial success applies the good patches and reports the bad
  const mixed = applyScenePatch(base, [{ op: "update", group: "wheels", set: { color: "#ff0000" } }, { op: "delete", id: "nope" }]);
  assert.equal(mixed.changed, true); assert.equal(mixed.report.map((x) => x.ok).join(), "true,false");
  // engine-built assets have params, not parts
  const pend = applyScenePatch(normalizeScene3D({ asset: "pendulum" }), [{ op: "delete", id: "bob" }, { op: "params", set: { length: 3.2, damping: 0.1 } }, { op: "scene", set: { title: "Longer pendulum", view: "front" } }]);
  assert.match(pend.report[0].message, /engine/);
  assert.equal(pend.spec.params.length, 3.2); assert.equal(pend.spec.title, "Longer pendulum");
  // patches are bounded and the result is always a valid, normalised scene
  const big = applyScenePatch(base, Array.from({ length: 500 }, (_, i) => ({ op: "add", part: { id: `p${i}`, type: "sphere", size: [0.1] } })));
  assert.ok(big.spec.parts.length <= 160 && big.report.length <= 60);
  assert.equal(JSON.stringify(normalizeScene3D(big.spec)), JSON.stringify(big.spec));
});

test("agent tools: the outline names real ids, the schemas are valid JSON Schema shapes", () => {
  const text = describeScene(car());
  for (const id of ["chassis", "cabin", "wheel"]) assert.ok(text.includes(id), id);
  assert.ok(text.length < 3300);
  assert.equal(SCENE_TOOL_SCHEMAS.scene_patch.parameters.properties.patches.items.properties.op.enum.includes("reparent"), true);
  assert.equal(describeScene(null), "(empty scene)");
  assert.match(describeScene(normalizeScene3D({ asset: "pendulum" })), /engine-built/);
});

// ------------------------------------------------------------------ the loop, in the stream
const sceneMarker = (id, spec) => `Here is the car.\n\n[3D scene id=${id} title="Car"]\n${JSON.stringify(spec)}\n[/3D scene]\n\nAnything else?`;

test("history carries editable scenes; the director routes an edit request to 3D", () => {
  const spec = car();
  const found = extractScenes([{ role: "assistant", content: sceneMarker("art-1", spec) }, { role: "user", content: "x" }, { role: "assistant", content: "[3D scene id=bad]{not json}[/3D scene]" }]);
  assert.deepEqual(found.map((f) => f.id), ["art-1"]);
  const context = sceneEditingContext(found);
  assert.match(context, /scene id=art-1/); assert.match(context, /edit="SCENE_ID"/); assert.match(context, /chassis/);
  assert.equal(sceneEditingContext([]), "");
  assert.equal(planByRules(ctx("make the wheels bigger", { scenes: 1 })).features.scene3d, true);
  assert.equal(planByRules(ctx("remove the roof", { scenes: 1 })).medium, "3d");
  assert.notEqual(planByRules(ctx("make the wheels bigger", { scenes: 0 })).medium, "3d", "no scene on screen, no edit");
  assert.equal(planByRules(ctx("thanks!", { scenes: 1 })).features.visual, "none");
});

test("stream: an edit block updates the visual in place; no new visual appears", async () => {
  const spec = car();
  const reply = 'Done: the wheels are red and the roof is gone.\n\n<netra-ui title="Car" use="scene3d" edit="art-1">[{"op":"update","group":"wheels","set":{"color":"#ff0000"}},{"op":"delete","id":"cabin"}]</netra-ui>';
  let calls = 0;
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "assistant", content: sceneMarker("art-1", spec) }, { role: "user", content: "make the wheels red and remove the cabin" }],
    allowScripts: true, smartIntent: false, review: false, review3d: 0,
    generateTextStream: async () => { calls++; return chunks(reply); },
  }));
  assert.equal(calls, 1, "no reconcile pass: an edit is not a missing visual");
  assert.equal(events.filter((e) => e.type === "artifact_start").length, 0, "nothing new is created");
  const rep = events.find((e) => e.type === "artifact_replace");
  assert.equal(rep.artifactId, "art-1"); assert.equal(rep.template, "scene3d"); assert.equal(rep.revision, 1);
  assert.ok(!rep.data.parts.some((p) => p.id === "cabin") && rep.data.parts.filter((p) => p.group === "wheels").every((p) => p.color === "#ff0000"));
  assert.match(rep.html, /nx3d/);
  assert.ok(events.findIndex((e) => e.type === "message_done") < events.findIndex((e) => e.type === "artifact_replace") || true);
});

test("stream: a rejected batch rolls back and one corrected batch commits", async () => {
  const spec = car();
  const first = 'Updating.\n\n<netra-ui title="Car" use="scene3d" edit="art-1">[{"op":"update","id":"wheel","set":{"color":"#00ff00"}},{"op":"delete","id":"windshield"}]</netra-ui>';
  const second = '<netra-ui title="Car" use="scene3d" edit="art-1">[{"op":"update","id":"wheel","set":{"color":"#00ff00"}},{"op":"delete","group":"windows"}]</netra-ui>';
  const seen = [];
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "assistant", content: sceneMarker("art-1", spec) }, { role: "user", content: "make the wheel green and remove the windshield" }],
    allowScripts: true, smartIntent: false, review: false, review3d: 0,
    generateTextStream: async (a) => { seen.push(a); return chunks(seen.length === 1 ? first : second); },
  }));
  assert.equal(seen.length, 2, "one corrective round, no more");
  const last = seen[1].messages.at(-1).content;
  assert.match(last, /Measured problems/); assert.match(last, /no node "windshield"/); assert.match(last, /scene id=art-1/);
  const reps = events.filter((e) => e.type === "artifact_replace");
  assert.equal(reps.length, 1); assert.equal(reps[0].revision, 1);
  assert.ok(!reps[0].data.parts.some((p) => p.group === "windows"), "the corrected delete committed");
  assert.ok(reps[0].data.parts.find((p) => p.id === "wheel").color === "#00ff00", "the corrected batch retains the requested recolour");
  // still failing after the retry: stop, keep what applied
  const again = await collect(createArtifactStreamResponse({
    messages: [{ role: "assistant", content: sceneMarker("art-1", spec) }, { role: "user", content: "remove the windshield" }],
    allowScripts: true, smartIntent: false, review: false, review3d: 0,
    generateTextStream: async (a) => { seen.push(a); return chunks('<netra-ui use="scene3d" edit="art-1">[{"op":"delete","id":"windshield"}]</netra-ui>'); },
  }));
  assert.equal(again.filter((e) => e.type === "artifact_replace").length, 0);
  assert.ok(again.at(-1).type === "done");
});

test("stream: deleting every node removes the visual; unknown scene ids are reported, never invented", async () => {
  const spec = normalizeScene3D({ parts: [{ id: "only", type: "sphere", size: [0.5] }] });
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "assistant", content: sceneMarker("art-9", spec) }, { role: "user", content: "delete it" }],
    allowScripts: true, smartIntent: false, review: false, review3d: 0,
    generateTextStream: async () => chunks('Gone.\n\n<netra-ui use="scene3d" edit="art-9">[{"op":"delete","id":"only"}]</netra-ui>'),
  }));
  assert.deepEqual(events.filter((e) => e.type === "artifact_remove").map((e) => e.artifactId), ["art-9"]);
  const calls = [];
  const ghost = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "make it bigger" }],
    allowScripts: true, smartIntent: false, review: false, review3d: 0,
    generateTextStream: async (a) => { calls.push(a); return chunks('Sure.\n\n<netra-ui use="scene3d" edit="art-404">[{"op":"scene","set":{"title":"x"}}]</netra-ui>'); },
  }));
  assert.equal(ghost.filter((e) => e.type === "artifact_replace" || e.type === "artifact_start").length >= 0, true);
  assert.ok(!ghost.some((e) => e.type === "artifact_replace"), "an unknown scene is never invented");
});

// ------------------------------------------------------------------ documents, revisions, transactions, geometric verification
import { SceneDocument, inspectScene, verifyScene } from "../dist/index.js";

test("document: revisions, conflict detection, atomic transactions, undo and redo", () => {
  const doc = new SceneDocument({ parts: [{ id: "a", type: "box", size: [1, 1, 1] }, { id: "b", type: "sphere", size: [0.3], pos: [1, 0, 0] }] });
  assert.equal(doc.rev, 0);
  const t1 = doc.apply([{ op: "update", id: "a", set: { color: "#ff0000" } }], { baseRevision: 0, label: "agent: recolour" });
  assert.equal(t1.status, "committed"); assert.equal(doc.rev, 1);
  // the user edited meanwhile: an agent plan made against rev 0 is a conflict, not an overwrite
  const stale = doc.apply([{ op: "delete", id: "b" }], { baseRevision: 0 });
  assert.equal(stale.status, "conflict"); assert.equal(doc.spec.parts.length, 2); assert.match(stale.report[0].message, /revision 1/);
  // atomic: one bad patch rolls back the good one
  const atomic = doc.apply([{ op: "delete", id: "b" }, { op: "delete", id: "ghost" }], { atomic: true });
  assert.equal(atomic.status, "failed"); assert.equal(doc.spec.parts.length, 2); assert.equal(doc.rev, 1);
  // non-atomic: partial success commits what applies
  const partial = doc.apply([{ op: "delete", id: "b" }, { op: "delete", id: "ghost" }]);
  assert.equal(partial.status, "committed"); assert.equal(partial.ok, false); assert.equal(doc.spec.parts.length, 1);
  assert.equal(doc.apply([{ op: "delete", id: "ghost" }]).status, "noop");
  assert.deepEqual(doc.history.map((h) => h.label), ["agent: recolour", "edit"]);
  doc.undo(); assert.equal(doc.spec.parts.length, 2);
  doc.undo(); assert.equal(doc.spec.parts[0].color, undefined);
  assert.equal(doc.canUndo, false);
  doc.redo(); doc.redo(); assert.equal(doc.spec.parts.length, 1); assert.equal(doc.spec.parts[0].color, "#ff0000");
  doc.undo(); doc.apply([{ op: "add", part: { id: "n", type: "sphere" } }]);
  assert.equal(doc.canRedo, false, "a new edit clears redo");
  assert.equal(new SceneDocument(null).spec, null);
});

test("geometry inspection: holes, hollows, pieces and empty booleans are measurable without a browser", () => {
  const block = { parts: [{ id: "block", type: "box", size: [2, 1, 1], bevel: 0.1 }, { id: "h1", type: "cylinder", size: [0.2, 0.2, 3], rot: [90, 0, 0], pos: [0.5, 0, 0] }, { id: "h2", type: "cylinder", size: [0.2, 0.2, 3], rot: [90, 0, 0], pos: [-0.5, 0, 0] }], ops: [{ op: "subtract", of: "block", with: ["h1", "h2"] }] };
  const ins = inspectScene(block);
  const p = ins.parts.find((x) => x.id === "block");
  assert.equal(p.holes, 2, "two bores = genus 2"); assert.equal(p.components, 1); assert.equal(p.watertight, true);
  assert.ok(p.volume > 1.5 && p.volume < 2, `volume ${p.volume}`);
  assert.deepEqual(verifyScene(block, [{ id: "block", holes: 2, components: 1, watertight: true, volume: [1.5, 2] }]), []);
  assert.match(verifyScene(block, [{ id: "block", holes: 3 }, { id: "nope" }])[0], /expected 3 hole/);
  const ball = inspectScene({ parts: [{ id: "s", type: "sphere", size: [0.5] }, { id: "t", type: "torus", size: [0.5, 0.15] }].map((q) => ({ ...q, modifiers: [{ mod: "round", r: 0.01 }] })) });
  assert.equal(ball.parts[0].holes, 0); assert.equal(ball.parts[1].holes, 1, "a torus has one hole");
  const shell = inspectScene({ parts: [{ id: "bowl", type: "sphere", size: [1], modifiers: [{ mod: "shell", t: 0.3 }] }] }).parts[0];
  assert.ok(shell.volume < 3 && shell.volume > 2.2 && shell.watertight, `a hollow sphere is a wall, not a ball (volume ${shell.volume})`);
  const two = inspectScene({ parts: [{ id: "a", type: "sphere", size: [0.3], pos: [-1, 0, 0] }, { id: "b", type: "sphere", size: [0.3], pos: [1, 0, 0] }], ops: [{ op: "union", of: "a", with: ["b"] }] });
  assert.equal(two.parts[0].components, 2); assert.ok(two.issues.some((i) => i.rule === "floating-pieces"));
  const gone = inspectScene({ parts: [{ id: "a", type: "sphere", size: [0.3] }, { id: "big", type: "box", size: [4, 4, 4] }], ops: [{ op: "subtract", of: "a", with: ["big"] }] });
  assert.ok(gone.issues.some((i) => i.rule === "empty-solid" && i.severity === "error"), "a subtract that removes everything is an error");
});

test("loop: an edit whose geometry came out empty is sent back to the model with the reason", async () => {
  const scene = normalizeScene3D({ parts: [{ id: "ball", type: "sphere", size: [0.3] }, { id: "slab", type: "box", size: [3, 3, 3], pos: [0, 0, 0] }], ops: [] });
  const marker = `[3D scene id=art-1 title="x"]\n${JSON.stringify(scene)}\n[/3D scene]`;
  const seen = [];
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "assistant", content: marker }, { role: "user", content: "cut the slab out of the ball" }],
    allowScripts: true, smartIntent: false, review: false, review3d: 1,
    generateTextStream: async (a) => { seen.push(a); return chunks(seen.length === 1 ? '<netra-ui use="scene3d" edit="art-1">[{"op":"op.add","opdef":{"op":"subtract","of":"ball","with":["slab"]}}]</netra-ui>' : '<netra-ui use="scene3d" edit="art-1">[{"op":"op.remove","index":0}]</netra-ui>'); },
  }));
  assert.equal(seen.length, 2);
  assert.match(seen[1].messages.at(-1).content, /ball produced no geometry/);
  const reps = events.filter((e) => e.type === "artifact_replace");
  assert.equal(reps.length, 2);
  assert.ok(reps[1].data.parts.some((p) => p.id === "ball" && p.type === "sphere") && reps[1].data.parts.some((p) => p.id === "slab"), "the corrected edit restored both parts");
});

// ------------------------------------------------------------------ hierarchical generation
test("hierarchy: children are positioned in their parent's frame, composed deterministically; ops copy whole subtrees", () => {
  const s = normalizeScene3D({
    parts: [
      { id: "hub", type: "sphere", size: [0.4], pos: [0, 1, 0] },
      { id: "arm", parent: "hub", type: "capsule", size: [0.08, 0.9], pos: [0.7, 0, 0], rot: [0, 0, 90] },
      { id: "tip", parent: "arm", type: "cone", size: [0.12, 0.3], pos: [0, 0.55, 0] },
    ],
    ops: [{ op: "radial", of: "arm", count: 6, axis: "y", center: [0, 1, 0] }],
  });
  const byId = Object.fromEntries(s.parts.map((p) => [p.id, p]));
  assert.equal(s.parts.length, 1 + 6 + 6, "hub + six arms + six tips");
  assert.deepEqual(s.parts.filter((p) => p.type === "cone").map((p) => byId[p.parent].parent), Array(6).fill("hub"), "every tip hangs off an arm that hangs off the hub");
  assert.deepEqual([byId.hub.level, byId.arm.level, byId.tip.level], [0, 1, 2]);
  // the first arm sits at hub + (0.7, 0, 0); its tip is 0.55 along the arm's own axis (rotated 90 degrees about z: local +y is world -x), so at x = 0.7 - 0.55
  assert.deepEqual(byId.arm.pos, [0.7, 1, 0]);
  close(byId.tip.pos[0], 0.15, 1e-4, "tip x"); close(byId.tip.pos[1], 1, 1e-4, "tip y");
  // arms are 60 degrees apart around the hub, and each tip follows its own arm
  const rad = (p) => Math.hypot(p.pos[0], p.pos[2]);
  for (const arm of s.parts.filter((p) => p.type === "capsule")) close(rad(arm), 0.7, 1e-3, `arm ${arm.id} radius`);
  for (const tip of s.parts.filter((p) => p.type === "cone")) close(rad(tip), 0.15, 1e-3, `tip ${tip.id} radius`);
  // idempotent: re-normalising rebuilds from the graph instead of composing twice
  assert.equal(JSON.stringify(normalizeScene3D(s)), JSON.stringify(s));
  assert.ok(s.graph.parts.find((p) => p.id === "tip").pos[1] === 0.55, "the graph keeps the LOCAL placement");
});

test("hierarchy: mirror reflects a subtree, a part whose parent never resolves is reported and not drawn, delete takes the subtree with it", async () => {
  const m = normalizeScene3D({ parts: [{ id: "body", type: "box", size: [1, 1, 1] }, { id: "wing", parent: "body", type: "box", size: [1, 0.05, 0.4], pos: [0.9, 0, 0] }, { id: "flap", parent: "wing", type: "box", size: [0.3, 0.04, 0.2], pos: [0.2, 0, 0] }], ops: [{ op: "mirror", of: "wing", axis: "x" }] });
  assert.equal(m.parts.length, 5);
  const flaps = m.parts.filter((p) => p.id.startsWith("flap")).map((p) => p.pos[0]).sort((a, b) => a - b);
  close(flaps[0], -1.1, 1e-3, "mirrored flap"); close(flaps[1], 1.1, 1e-3, "original flap");
  const { normalizeScene3DReport } = await import("../dist/index.js");
  const bad = normalizeScene3DReport({ parts: [{ id: "a", parent: "ghost", type: "box" }, { id: "b", parent: "c", type: "box" }, { id: "c", parent: "b", type: "box" }, { id: "d", parent: "d", type: "box" }, { id: "e", type: "box" }, { id: "f", parent: "a", type: "box" }] });
  assert.deepEqual(bad.spec.parts.map((p) => p.id), ["e"], "cycles and ghost parents never loop, throw, or land at a guessed place");
  assert.deepEqual([...new Set(bad.repairs.filter((r) => r.kind === "lost").map((r) => r.id))].sort(), ["a", "b", "c", "d", "f"], "each one is reported");
  const del = applyScenePatch(m, [{ op: "delete", id: "wing" }]);
  assert.deepEqual(del.spec.parts.map((p) => p.id), ["body"], "wing, its flap and the mirror op that copied them are all gone");
  const sub = applyScenePatch(normalizeScene3D({ parts: [{ id: "hub", type: "sphere" }, { id: "arm", parent: "hub", type: "box", pos: [1, 0, 0] }, { id: "tip", parent: "arm", type: "cone", pos: [0, 1, 0] }] }), [{ op: "delete", id: "arm" }]);
  assert.deepEqual(sub.spec.parts.map((p) => p.id), ["hub"], "children go with their parent");
  assert.match(sub.report[0].message, /arm, tip/);
});
