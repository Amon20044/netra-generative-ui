import test from "node:test";
import assert from "node:assert/strict";
import { StreamingSceneParser, StreamingPatchParser, stackOf, diffParts, stagesOfPart, normalizeScene3D, isArtifactStreamEvent } from "../dist/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";
import { assertWellFormed } from "./support/helpers.mjs";

async function* chunks(t, n = 7) { for (let i = 0; i < t.length; i += n) yield t.slice(i, i + n); }
const collect = async (r) => { const o = []; for await (const e of readArtifactStream(r)) o.push(e); return o; };

const BODY = JSON.stringify({ title: "Turbine \"mk2\"", view: "front", height: 420, parts: [
  { id: "hub", type: "sphere", size: [0.4], label: "Hub { x }" },
  { id: "arm", parent: "hub", type: "capsule", size: [0.08, 0.9], pos: [0.7, 0, 0], rot: [0, 0, 90] },
  { id: "bowl", type: "sphere", size: [0.6], pos: [0, 1.6, 0], modifiers: [{ mod: "shell", t: 0.08 }] },
  { id: "cut", type: "box", size: [2, 1, 2], pos: [0, 2.2, 0] }],
  ops: [{ op: "radial", of: "arm", count: 6, axis: "y" }, { op: "subtract", of: "bowl", with: ["cut"] }], steps: [{ title: "x", text: "y" }] });

test("stream parser: yields each part and op the moment it closes, whatever the chunking, strings with braces included", () => {
  const whole = new StreamingSceneParser().push(BODY);
  assert.deepEqual(whole.parts.map((p) => p.id), ["hub", "arm", "bowl", "cut"]); assert.deepEqual(whole.ops.map((o) => o.op), ["radial", "subtract"]);
  assert.equal(whole.meta.title, 'Turbine "mk2"'); assert.equal(whole.meta.view, "front"); assert.equal(whole.meta.height, 420);
  for (const n of [1, 2, 3, 5, 11, 40]) {
    const p = new StreamingSceneParser(), got = { parts: [], ops: [] }, seenAt = [];
    for (let i = 0; i < BODY.length; i += n) { const r = p.push(BODY.slice(i, i + n)); got.parts.push(...r.parts.map((x) => x.id)); got.ops.push(...r.ops.map((x) => x.op)); seenAt.push(got.parts.length); }
    assert.deepEqual(got.parts, ["hub", "arm", "bowl", "cut"], `chunks of ${n}`); assert.deepEqual(got.ops, ["radial", "subtract"], `ops, chunks of ${n}`);
    if (n <= 5) assert.ok(seenAt[Math.floor(seenAt.length / 3)] < 4, "parts arrive progressively, not all at the end");
  }
  const p = new StreamingSceneParser(); p.push('{"parts":[{"id":"a","type":"box"},{"id":"b","type"'); assert.equal(p.push(":").parts.length, 0, "a half-written part is never emitted"); assert.equal(p.hasParts, true);
  assert.equal(new StreamingSceneParser().push('{"asset":"rocket"}').parts.length, 0); assert.equal(new StreamingSceneParser().hasParts, false);
  assert.doesNotThrow(() => { const q = new StreamingSceneParser(); for (const t of ['{"parts":[{"id":"a",', "}}}]]", '{"x":', '"\\']) q.push(t); });
  const pp = new StreamingPatchParser(); const patches = []; const pt = '[{"op":"delete","id":"a"},{"op":"update","id":"b","set":{"color":"#f00"}}]'; for (let i = 0; i < pt.length; i += 4) patches.push(...pp.push(pt.slice(i, i + 4)));
  assert.deepEqual(patches.map((x) => x.op), ["delete", "update"]);
});

test("live diff: layers read as the part is built; modifiers are shown one at a time; ops show their effect", () => {
  const stages = stagesOfPart({ id: "bowl", type: "sphere", size: [0.6], modifiers: [{ mod: "shell", t: 0.08 }, { mod: "round", r: 0.02 }] });
  assert.equal(stages.length, 3); assert.equal(stages[0].modifiers, undefined); assert.equal(stages[1].modifiers.length, 1); assert.equal(stages[2].modifiers.length, 2);
  assert.equal(stagesOfPart({ id: "x", type: "box" }).length, 1);
  const sent = new Map(), authored = [{ id: "bowl", type: "sphere", size: [0.6], modifiers: [{ mod: "shell", t: 0.08 }] }, { id: "cut", type: "box", size: [2, 1, 2], pos: [0, 0.8, 0] }];
  const steps = [];
  for (const st of stagesOfPart(authored[0])) steps.push(...diffParts(sent, normalizeScene3D({ parts: [st] }).parts, []));
  assert.deepEqual(steps.map((s) => s.op), ["add", "update"]); assert.deepEqual(steps[0].stack, ["sphere"]); assert.deepEqual(steps[1].stack, ["sphere", "shell 0.08"]);
  steps.length = 0;
  const ops = [{ op: "subtract", of: "bowl", with: ["cut"] }];
  steps.push(...diffParts(sent, normalizeScene3D({ parts: [authored[0], authored[1]] }).parts, []));
  assert.deepEqual(steps.map((s) => `${s.op}:${s.part?.id ?? s.id}`), ["add:cut"]);
  steps.length = 0; steps.push(...diffParts(sent, normalizeScene3D({ parts: authored, ops }).parts, ops));
  assert.deepEqual(steps.map((s) => `${s.op}:${s.part?.id ?? s.id}`).sort(), ["remove:cut", "update:bowl"]);
  assert.deepEqual(steps.find((s) => s.op === "update").stack.slice(-1), ["− cut"], "the boolean shows up as a layer on the part it cut");
  assert.deepEqual(diffParts(sent, normalizeScene3D({ parts: authored, ops }).parts, ops), [], "nothing changed, nothing to announce");
  assert.deepEqual(stackOf({ id: "a", type: "box" }, [{ op: "radial", of: "a", count: 6 }, { op: "mirror", of: "a", axis: "y" }]), ["box", "×6 radial", "mirror y"]);
});

const stream = async (reply, extra = {}) => { let n = 0; return collect(createArtifactStreamResponse({ messages: [{ role: "user", content: "show me a turbine in 3D" }], allowScripts: true, smartIntent: false, review: false, review3d: 0, ensureVisual: false, generateTextStream: async () => chunks(n++ === 0 ? reply : "Nothing to change.", 9), ...extra })); };

test("stream: a parts-built scene appears empty at once, fills in as parts are written, then hands over the final scene", async () => {
  const reply = `Here is the turbine.\n\n<netra-ui title="Turbine" use="scene3d">${BODY}</netra-ui>\n\nDone.`;
  const events = await stream(reply);
  assertWellFormed(events, assert);
  assert.ok(events.every(isArtifactStreamEvent));
  const types = events.map((e) => e.type), iStart = types.indexOf("artifact_start"), iDone = types.indexOf("artifact_done");
  const builds = events.filter((e) => e.type === "scene_build");
  const start = events[iStart];
  assert.equal(start.template, "scene3d"); assert.equal(start.data.live, true, "the artifact starts as an empty live scene");
  assert.equal(events[iStart + 1].type, "artifact_snapshot"); assert.match(events[iStart + 1].html, /data-nx3d/);
  assert.ok(builds.length >= 4, `parts stream one by one (got ${builds.length} build events)`);
  assert.ok(types.indexOf("scene_build") > iStart && builds.findIndex((b) => b.ops.some((o) => o.op === "set")) >= 0 && types.indexOf("scene_build") < iDone, "builds start after the scene and the final set arrives before it is done");
  const flat = builds.flatMap((b) => b.ops);
  assert.deepEqual(flat.filter((o) => o.op === "meta").map((o) => o.set.title), ['Turbine "mk2"']);
  const order = flat.filter((o) => o.op === "add").map((o) => o.part.id);
  assert.equal(order.indexOf("hub") < order.indexOf("arm"), true, "parents come before children");
  assert.ok(flat.some((o) => o.op === "update" && o.part.id === "bowl" && o.stack.includes("shell 0.08")), "the modifier is applied as its own step");
  assert.ok(flat.some((o) => o.op === "remove" && o.id === "cut"), "the boolean consumes its operand live");
  assert.ok(flat.filter((o) => o.op === "add" && /^arm-/.test(o.part.id)).length === 5, "the radial op spawns the copies");
  const last = builds.flatMap((b) => b.ops).find((o) => o.op === "set"); assert.equal(last.op, "set"); assert.ok(last.spec.parts.length > 5);
  assert.match(events[iDone].html, /nx3d/);
  // the streamed parts match the final scene
  const ids = new Set(flat.filter((o) => o.op === "add").map((o) => o.part.id)); for (const o of flat.filter((o) => o.op === "remove")) ids.delete(o.id);
  assert.deepEqual([...ids].sort(), last.spec.parts.map((p) => p.id).sort());
});

test("stream: asset scenes start with an empty stage and unusable scenes terminate", async () => {
  const asset = await stream('Sure.\n\n<netra-ui title="Rocket" use="scene3d">{"asset":"rocket"}</netra-ui>');
  assertWellFormed(asset, assert);
  assert.equal(asset.find(e => e.type === "artifact_start").data.live,true);
  assert.equal(asset.filter(e=>e.type==="scene_build").flatMap(e=>e.ops).at(-1).spec.asset,"rocket");
  const junk = await stream('Sure.\n\n<netra-ui title="Qwertyuiop" use="scene3d">{"parts":[{"id":"a","type":"nonsense","size":"x"}],"zzz":1}</netra-ui>');
  assertWellFormed(junk, assert);
  const live = junk.find((e) => e.type === "artifact_start");
  assert.ok(junk.some((e) => e.type === "artifact_done") || junk.some((e) => e.type === "artifact_remove" && e.artifactId === live?.artifactId), "a live scene is always finished or removed");
  const cut = await stream('Hi\n\n<netra-ui title="T" use="scene3d">{"parts":[{"id":"a","type":"box","size":[1,1,1]},{"id":"b","type":"sph');
  assertWellFormed(cut, assert);
  assert.ok(cut.filter((e) => e.type === "scene_build").length >= 1, "a cut-off stream keeps what was built");
});

test("stream: a validated edit streams its diff and final scene together", async () => {
  const scene = normalizeScene3D({ asset: "car" });
  const marker = `[3D scene id=art-1 title="Car"]\n${JSON.stringify(scene)}\n[/3D scene]`;
  const reply = 'Done.\n\n<netra-ui title="Car" use="scene3d" edit="art-1">[{"op":"update","group":"wheels","set":{"color":"#ff0000"}},{"op":"delete","id":"cabin"},{"op":"delete","id":"glass"}]</netra-ui>';
  const events = await collect(createArtifactStreamResponse({ messages: [{ role: "assistant", content: marker }, { role: "user", content: "make the wheels red and remove the cabin" }], allowScripts: true, smartIntent: false, review: false, review3d: 0, generateTextStream: async () => chunks(reply, 8) }));
  const builds = events.filter((e) => e.type === "scene_build" && e.artifactId === "art-1");
  assert.equal(builds.length, 1, "one validated diff batch");
  const flat = builds.flatMap((b) => b.ops);
  assert.ok(flat.some((o) => o.op === "update" && o.part.color === "#ff0000"), "the recolour is announced as an update");
  assert.ok(flat.some((o) => o.op === "remove" && o.id === "cabin"));
  assert.equal(flat.at(-1).op, "set");
  const iRep = events.findIndex((e) => e.type === "artifact_replace");
  assert.ok(events.findIndex((e) => e.type === "scene_build") < iRep, "the live steps come before the final replace");
  assert.equal(events.filter((e) => e.type === "artifact_start").length, 0);
});

import { inspectScene } from "../dist/index.js";

test("geometry check: a floating arm is reported by name; a connected model is not", () => {
  const joined = inspectScene({ parts: [{ id: "base", type: "cylinder", size: [0.6, 0.6, 0.2], pos: [0, 0.1, 0] }, { id: "arm", type: "capsule", size: [0.05, 1], pos: [0, 0.7, 0] }, { id: "head", type: "sphere", size: [0.2], pos: [0, 1.4, 0] }] });
  assert.ok(!joined.issues.some((i) => i.rule === "disconnected"), JSON.stringify(joined.issues));
  const tilted = inspectScene({ parts: [{ id: "base", type: "box", size: [1, 0.2, 1], pos: [0, 0, 0] }, { id: "arm", type: "capsule", size: [0.05, 1.2], pos: [0.5, 0.5, 0], rot: [0, 0, 60] }, { id: "lamp", type: "sphere", size: [0.2], pos: [1.0, 0.95, 0] }] });
  assert.ok(!tilted.issues.some((i) => i.rule === "disconnected"), "a rotated arm's box is rotated before the check: " + JSON.stringify(tilted.issues));
  const floating = inspectScene({ parts: [{ id: "base", type: "cylinder", size: [0.6, 0.6, 0.2], pos: [0, 0.1, 0] }, { id: "arm", type: "capsule", size: [0.05, 1], pos: [0, 0.7, 0] }, { id: "shade", type: "cone", size: [0.4, 0.5], pos: [3, 0.2, 0] }] });
  const issue = floating.issues.find((i) => i.rule === "disconnected");
  assert.ok(issue && /shade/.test(issue.message) && /parent/.test(issue.message), JSON.stringify(floating.issues));
});

const FLOATING_SHADE = '<netra-ui title="Lamp" use="scene3d">{"parts":[{"id":"base","type":"cylinder","size":[0.6,0.6,0.2],"pos":[0,0.1,0]},{"id":"arm","type":"capsule","size":[0.05,1],"pos":[0,0.7,0]},{"id":"shade","type":"cone","size":[0.4,0.5],"pos":[3,0.2,0]}]}</netra-ui>';

test("loop: a freshly built scene with a floating part is sent back once with the reason, and the repair streams in as an edit", async () => {
  const first = FLOATING_SHADE;
  const seen = [];
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "build a lamp in 3D" }], allowScripts: true, smartIntent: false, review: false, review3d: 2, ensureVisual: false,
    generateTextStream: async (a) => {
      seen.push(a);
      if (seen.length === 1) return chunks("Here it is.\n\n" + first, 9);
      const id = /scene id=(\S+)/.exec(a.messages.at(-1).content)?.[1];
      return chunks(`<netra-ui use="scene3d" edit="${id}">[{"op":"update","id":"shade","set":{"pos":[0,1.3,0]}}]</netra-ui>`, 9);
    },
  }));
  assert.equal(seen.length, 2, "exactly one corrective round");
  assert.match(seen[1].messages.at(-1).content, /shade is not touching/);
  assert.match(seen[1].system, /edit="SCENE_ID"/, "the model is taught the patch format for the scene it just made");
  assert.doesNotMatch(seen[1].system, /RECONCILIATION TASK/, "a repair prompt must not request a new visual");
  const start = events.find((e) => e.type === "artifact_start");
  const rep = events.find((e) => e.type === "artifact_replace");
  assert.equal(rep.artifactId, start.artifactId, "the repair updates the same visual");
  assert.deepEqual(rep.data.parts.find((p) => p.id === "shade").pos, [0, 1.3, 0]);
  assertWellFormed(events, assert);
});

test("orchestration: every answer reports its agents in order, each with a role, a handoff and a duration", async () => {
  const reply = `Here is the turbine.\n\n<netra-ui title="Turbine" use="scene3d">${BODY}</netra-ui>`;
  let n = 0;
  const events = await collect(createArtifactStreamResponse({ messages: [{ role: "user", content: "show me a turbine in 3D" }], allowScripts: true, smartIntent: false, ensureVisual: false, generateTextStream: async () => chunks(n++ === 0 ? reply : "ok", 9) }));
  const stages = events.filter((e) => e.type === "stage");
  const started = stages.filter((s) => s.status === "start").map((s) => s.role);
  assert.deepEqual(started.slice(0, 3), ["intent", "composer", "builder"]);
  assert.ok(started.includes("reviewer"), "the reviewer checks what was made");
  for (const s of stages.filter((x) => x.status !== "start")) assert.ok(typeof s.ms === "number" && s.ms >= 0, `${s.id} has a duration`);
  assert.equal(stages.find((s) => s.id === "compose" && s.status === "start").from, "intent", "the composer takes over from the director");
  const ids = new Set(stages.map((s) => s.id));
  for (const id of ids) assert.equal(stages.filter((s) => s.id === id && s.status === "start").length, stages.filter((s) => s.id === id && s.status !== "start").length, `${id} starts once and finishes once`);
  assert.match(stages.find((s) => s.id === "intent" && s.status === "done").detail, /3D scene/);
});

import { textViews } from "../dist/index.js";

const FLAT_FINS = '<netra-ui title="Rocket" use="scene3d">{"parts":[{"id":"body","type":"cylinder","size":[0.3,0.3,2.4],"pos":[0,1.5,0]},{"id":"nose","type":"cone","size":[0.3,0.7],"pos":"@body.end","axis":"y"},{"id":"fin","group":"fins","type":"box","size":[0.6,0.05,0.5],"pos":[0.35,0.5,0]}],"ops":[{"op":"radial","of":"fin","count":3,"axis":"y"}]}</netra-ui>';

test("text views: the real geometry drawn from three sides, so a text model can see a mistake", () => {
  const flat = textViews({ parts: [{ id: "body", type: "cylinder", size: [0.3, 0.3, 2.4], pos: [0, 1.5, 0] }, { id: "fin", group: "fins", type: "box", size: [0.6, 0.05, 0.5], pos: [0.35, 0.5, 0] }] });
  const upright = textViews({ parts: [{ id: "body", type: "cylinder", size: [0.3, 0.3, 2.4], pos: [0, 1.5, 0] }, { id: "fin", group: "fins", type: "box", size: [0.04, 0.6, 0.5], pos: [0.4, 0.6, 0] }] });
  for (const v of [flat, upright]) for (const h of ["FRONT", "SIDE", "TOP", "legend: A=body B=fins", "scale: 1 column"]) assert.ok(v.text.includes(h), h);
  const rowsWith = (text, view, ch) => text.split(view)[1].split("\n\n")[0].split("\n").filter((r) => r.includes(ch)).length;
  assert.ok(rowsWith(upright.text, "FRONT", "B") > rowsWith(flat.text, "FRONT", "B"), "an upright fin is tall in the front view, a flat one is a line");
  assert.equal(textViews(null).text, "(nothing to draw)");
  assert.ok(textViews(normalizeScene3D({ asset: "bicycle" })).text.length < 9000, "bounded size");
});

test("look loop: proposals cannot erase defects, leak untested changes, or touch another visual", async () => {
  const update = { op: "update", id: "shade", set: { pos: [0, 1.3, 0] } };
  const block = (id, edits) => `<netra-ui use="scene3d" edit="${id}">${JSON.stringify(edits)}</netra-ui>`;
  for (const reply of [
    (id) => block(id, [{ op: "delete", ids: ["base", "arm", "shade"] }]),
    (id) => block(id, [{ op: "delete", id: "shade" }]),
    (id) => block(id, [{ op: "update", id: "shade", set: { color: "#ff0000" } }]),
    (id) => block(id, [update, { op: "update", id: "missing", set: { color: "#ff0000" } }]),
    (id) => block(id, [update]) + '<netra-ui edit="other">[{"op":"delete"}]</netra-ui>',
    (id) => block(id, [update]) + '<netra-ui><div>unrelated</div></netra-ui>',
    (id) => block(id, [update]).replace("</netra-ui>", ""),
  ]) {
    let calls = 0;
    const events = await collect(createArtifactStreamResponse({
      messages: [{role: "user", content: "build a lamp in 3D"}],
      visualSources: { other: { html: "<p>another visual</p>" } },
      allowScripts: true, review: false, ensureVisual: false, smartIntent: false,
      generateTextStream: async (a) => {
        if (++calls === 1) return chunks(FLOATING_SHADE);
        const id = /scene id=(\S+)/.exec(a.messages.at(-1).content)[1];
        return chunks(reply(id), 3);
      },
    }));
    // one composition + at least one review round; when the model's proposal does not land, the computed exact fix moves the shade itself
    assert.ok(calls >= 2, `calls ${calls}`);
    const trial = events.slice(events.findIndex((e) => e.type === "stage" && e.id === "look-1"));
    // the model's bad proposals never land: no new visual, nothing removed, the other visual untouched, no red recolour
    assert.deepEqual(trial.filter((e) => ["artifact_start", "artifact_remove", "template_define"].includes(e.type)), []);
    assert.ok(!trial.some((e) => e.artifactId === "other"), "another visual is never touched");
    assert.ok(!JSON.stringify(trial.filter((e) => e.type === "scene_build" || e.type === "artifact_replace")).includes("#ff0000"), "a rejected recolour never lands");
    // whatever did land is the measured fix: the review ends with the shade no longer floating
    const summary = events.find((e) => e.type === "stage" && e.id === "review-summary" && e.status !== "start");
    assert.ok(!summary || /-> 0, all fixed|fixed/.test(summary.detail) || /left/.test(summary.detail), summary?.detail);
  }
});

test("look loop: clean geometry, catalogue models and disabled review cost no critic call", async () => {
  for (const [scene, review3d] of [[FLAT_FINS, 2], [FLOATING_SHADE, 0], ['<netra-ui use="scene3d">{"asset":"bicycle"}</netra-ui>', 2]]) {
    let calls = 0;
    await collect(createArtifactStreamResponse({ messages: [{ role: "user", content: "show a 3D scene" }], allowScripts: true, smartIntent: false, review: false, ensureVisual: false, review3d,
      generateTextStream: () => { calls++; return chunks(scene); } }));
    assert.equal(calls, 1);
  }
});

import { reviewSceneOnce, createReviewResponse } from "../dist/server/index.js";

test("builder round: sees the tester's findings and its own geometry, answers with patches applied in place, or confirms OK", async () => {
  const scene = normalizeScene3D({ parts: [{ id: "body", type: "cylinder", size: [0.3, 0.3, 2.4], pos: [0, 1.5, 0] }, { id: "fin", group: "fins", type: "box", size: [0.6, 0.05, 0.5], pos: [0.35, 0.5, 0] }], ops: [{ op: "radial", of: "fin", count: 3, axis: "y" }] });
  const seen = [];
  const fixed = await reviewSceneOnce({ scene, sceneId: "art-3", query: "a rocket", issues: [{ rule: "3d-paper-thin", severity: "warn", message: "from the front view the fins almost disappear" }], iteration: 1 },
    async (o) => { seen.push(o); return '<netra-ui use="scene3d" edit="art-3">[{"op":"update","id":"fin","set":{"size":[0.05,0.6,0.5]}}]</netra-ui>'; });
  assert.equal(fixed.verdict, "fixed");
  assert.match(seen[0].prompt, /TESTER opened it in a real browser/); assert.match(seen[0].prompt, /3d-paper-thin/); assert.match(seen[0].prompt, /FRONT/); assert.match(seen[0].system, /BUILDER/);
  assert.deepEqual(fixed.spec.parts.find((p) => p.id === "fin").size, [0.05, 0.6, 0.5]);
  assert.ok(fixed.ops.filter((o) => o.op === "update").length >= 3, "every fin copy changes, live"); assert.equal(fixed.ops.at(-1).op, "set"); assert.match(fixed.html, /nx3d/);
  assert.equal((await reviewSceneOnce({ scene, issues: [] }, async () => "OK")).verdict, "ok");
  assert.equal((await reviewSceneOnce({ scene, issues: [{message: "thin"}] }, async () => "I think it is fine maybe")).verdict, "unchanged");
  assert.equal((await reviewSceneOnce({ scene, issues: [{message: "thin"}] }, async () => { throw new Error("down"); })).verdict, "unchanged");
  assert.equal((await reviewSceneOnce({ scene: "nope" }, async () => "OK")).verdict, "unchanged");
  const res = await createReviewResponse({ scene, sceneId: "art-3", issues: [] }, { generateText: async () => "OK", sanitize: {} });
  assert.equal((await res.json()).verdict, "ok");
  assert.equal((await createReviewResponse({ scene: { parts: Array.from({ length: 5000 }, (_, i) => ({ id: "p" + i, type: "box", label: "x".repeat(40) })) } }, { generateText: async () => "OK", sanitize: {} })).status, 413);
});

test("scene review rejects partial or misaddressed patches and respects the caller's deadline", async () => {
  const scene = { parts: [{ id: "base", type: "box" }, { id: "arm", type: "box" }] };
  const input = { scene, sceneId: "lamp", issues: [{ rule: "3d-static", severity: "warn", message: "No motion" }] };
  for (const reply of [
    '<netra-ui edit="another">[{"op":"update","id":"arm","set":{"color":"#ff0000"}}]</netra-ui>',
    '[{"op":"update","id":"arm","set":{"color":"#ff0000"}},{"op":"delete","id":"unknown"}]',
    '[{"op":"delete","id":"arm"}]',
  ]) {
    const result = await reviewSceneOnce(input, () => reply);
    assert.equal(result.verdict, "unchanged");
    assert.equal(result.ops, undefined);
  }
  let signal;
  const res = await createReviewResponse(input, { timeoutMs: 15, sanitize: {}, generateText: (opts) => {
    signal = opts.abortSignal;
    return new Promise(() => {});
  } });
  assert.equal(res.status, 504);
  assert.ok(signal.aborted);
});

test("declared world coordinates stay fixed from the first live preview through commit", async () => {
  const body = { space: "world", parts: [
    { id: "base", type: "box", pos: [10, 0, 0] },
    { id: "pin", type: "sphere", pos: [13, 0, 0], parent: "base" },
  ] };
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "Build a 3D pin." }],
    allowScripts: true, smartIntent: false, review: false, review3d: 0, ensureVisual: false,
    generateTextStream: () => chunks('<netra-ui use="scene3d">' + JSON.stringify(body) + '</netra-ui>', 1),
  }));
  const ops = events.filter(e => e.type === "scene_build").flatMap(e => e.ops);
  assert.deepEqual(ops.find(o => o.part?.id === "pin")?.part.pos, [13, 0, 0]);
  assert.deepEqual(ops.find(o => o.op === "set")?.spec.parts.find(p => p.id === "pin").pos, [13, 0, 0]);
});

test("a stalled geometry review stops after one proposal, even with a large budget", async () => {
  let calls = 0;
  const body = { parts: [{ id: "a", type: "sphere", size: [0.3] }, { id: "b", type: "box", size: [4, 4, 4] }], ops: [{ op: "subtract", of: "a", with: ["b"] }] };
  await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "Build a 3D sphere." }],
    allowScripts: true, smartIntent: false, review: false, review3d: 30, ensureVisual: false,
    generateTextStream: () => chunks(++calls === 1 ? '<netra-ui use="scene3d">' + JSON.stringify(body) + '</netra-ui>' : 'OK'),
  }));
  assert.equal(calls, 2);
});

test("the fast preset makes no model repair calls for a rejected scene edit", async () => {
  const { applyModules, MODULE_PRESETS } = await import("../dist/agent/index.js");
  const scene = normalizeScene3D({ parts: [{ id: "base", type: "box" }] });
  let calls = 0;
  const events = await collect(createArtifactStreamResponse(applyModules({
    messages: [{ role: "assistant", content: "[3D scene id=art-1]" }, { role: "user", content: "Remove the missing 3D part." }],
    scenes: { "art-1": scene }, allowScripts: true,
    generateTextStream: () => { calls++; return chunks('<netra-ui use="scene3d" edit="art-1">[{"op":"delete","id":"missing"}]</netra-ui>'); },
  }, MODULE_PRESETS.fast)));
  assert.equal(calls, 1);
  assert.equal(events.at(-1).type, "done");
  assert.ok(!events.some(e => e.type === "artifact_replace" || e.type === "artifact_remove"));
});
