// Two edits against one revision: one commits, the other is re-applied to the newer copy or reported as a recoverable conflict.
// Never a silent overwrite of newer work.
import test from "node:test";
import assert from "node:assert/strict";
import { rebaseEdit } from "../dist/client/index.js";
import { normalizeScene3D, applyScenePatch } from "../dist/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";

async function* chunks(t, n = 9) { for (let i = 0; i < t.length; i += n) yield t.slice(i, i + n); }
const collect = async (r) => { const o = []; for await (const e of readArtifactStream(r)) o.push(e); return o; };

test("the server says which operations produced a replacement, so a client can rebase them", async () => {
  const html = '<div class="nx-card"><h2 id="t">Old title</h2><p id="p">Body</p></div>';
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "rename the title to New title" }], smartIntent: false, review: false, ensureVisual: false, allowScripts: true,
    visualSources: { art_1: { title: "Card", html } },
    generateTextStream: async () => chunks('Done.\n\n<netra-ui edit="art_1">[{"op":"text","id":"t","text":"New title"}]</netra-ui>'),
  }));
  const rep = events.find((e) => e.type === "artifact_replace");
  assert.ok(rep, JSON.stringify(events.map((e) => e.type)));
  assert.equal(rep.editKind, "html");
  assert.deepEqual(rep.edits, [{ op: "text", id: "t", text: "New title" }]);
});

test("html: a text edit made on an older copy is re-applied to the newer copy (both changes survive)", () => {
  const older = '<div><h2 id="t">Old title</h2><p id="p">Body</p></div>';
  const newer = '<div><h2 id="t">Old title</h2><p id="p">Body, fixed by review</p></div>';
  const ev = { type: "artifact_replace", artifactId: "a", html: older.replace("Old title", "New title"), reason: "renamed", revision: 1, edits: [{ op: "text", id: "t", text: "New title" }], editKind: "html" };
  const r = rebaseEdit({ id: "a", html: newer, status: "complete" }, ev);
  assert.ok(r && /New title/.test(r.html) && /fixed by review/.test(r.html), "the edit lands and the review fix is kept");
});

test("html: an edit that adds markup is never re-applied without the server's sanitiser: it is a recoverable conflict", () => {
  const newer = '<div><h2 id="t">Old</h2><p id="p">fixed</p></div>';
  for (const edits of [[{ op: "inner", id: "p", html: "<b>x</b>" }], [{ op: "attr", id: "t", name: "onclick", value: "alert(1)" }], [{ find: "Old", replace: "<img src=x onerror=alert(1)>" }]]) {
    assert.equal(rebaseEdit({ id: "a", html: newer }, { type: "artifact_replace", artifactId: "a", html: "", reason: "", revision: 1, edits, editKind: "html" }), null, JSON.stringify(edits));
  }
  assert.equal(rebaseEdit({ id: "a", html: newer }, { type: "artifact_replace", artifactId: "a", html: "", reason: "", revision: 1, edits: [{ op: "text", id: "gone", text: "x" }], editKind: "html" }), null, "an edit whose target vanished is a conflict, not a partial change");
});

test("scene: a patch made on an older copy is re-applied to the newer scene (review fix + user edit both survive)", () => {
  const v1 = normalizeScene3D({ parts: [{ id: "body", type: "box", size: [1, 1, 1] }, { id: "lamp", type: "sphere", size: [0.2], pos: [0, 1, 0] }] });
  const v2 = applyScenePatch(v1, [{ op: "update", id: "lamp", set: { pos: [0, 0.6, 0] } }]).spec; // the review fix that landed meanwhile
  const userEdit = [{ op: "update", id: "body", set: { color: "#ff0000" } }];
  const r = rebaseEdit({ id: "s", html: "<div>v2</div>", source: { template: "scene3d", data: v2 } }, { type: "artifact_replace", artifactId: "s", html: "<div>v1+edit</div>", reason: "recoloured", revision: 1, edits: userEdit, editKind: "scene" });
  assert.ok(r, "rebased");
  const parts = Object.fromEntries(r.source.data.parts.map((p) => [p.id, p]));
  assert.equal(parts.body.color, "#ff0000", "the user's edit");
  assert.deepEqual(parts.lamp.pos, [0, 0.6, 0], "the review fix is not lost");
  assert.match(r.html, /data-nx3d|nx3d/, "re-rendered through the scene template");
  const gone = rebaseEdit({ id: "s", html: "x", source: { template: "scene3d", data: v2 } }, { type: "artifact_replace", artifactId: "s", html: "", reason: "", revision: 1, edits: [{ op: "delete", id: "ghost" }], editKind: "scene" });
  assert.equal(gone, null, "a patch that no longer applies is a conflict");
});
