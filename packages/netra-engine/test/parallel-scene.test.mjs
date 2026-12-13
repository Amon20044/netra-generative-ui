// Parallel 3D: the modeler builds the scene while the composer explains; the scene lands where the composer marked it (or at the next
// paragraph break once ready, or after the prose), never inside another visual, never twice, and the marker never reaches the reader.
import test from "node:test";
import assert from "node:assert/strict";
import { spliceScene, extractSceneBlock, createArtifactStreamResponse } from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function* timed(parts) { for (const [ms, t] of parts) { if (ms) await sleep(ms); yield t; } }
const all = async (it) => { let s = ""; for await (const c of it) s += c; return s; };
const SCENE = '<netra-ui title="Pump" use="scene3d">{"parts":[{"id":"body","type":"box"}]}</netra-ui>';

test("ready before the marker: the scene goes exactly at the marker, which disappears", async () => {
  const placed = [];
  const out = await all(spliceScene(timed([[0, "Intro paragraph.\n\n[[3"], [5, "D]]\n\nMore text.\n\nEnd."]]), Promise.resolve(SCENE), { onPlaced: (w) => placed.push(w) }));
  assert.ok(!out.includes("[[3D]]") && !out.includes("[[3"), out);
  assert.ok(out.indexOf("Intro paragraph.") < out.indexOf(SCENE) && out.indexOf(SCENE) < out.indexOf("More text."), out);
  assert.deepEqual(placed, ["marker"]);
});

test("ready after the marker: the scene goes at the next paragraph break, not mid-sentence", async () => {
  const scene = sleep(30).then(() => SCENE);
  const out = await all(spliceScene(timed([[0, "Intro.\n\n[[3D]]\n\nFirst para"], [50, "graph continues.\n\nSecond paragraph."]]), scene));
  assert.ok(out.indexOf("First paragraph continues.") < out.indexOf(SCENE) && out.indexOf(SCENE) < out.indexOf("Second paragraph."), out);
});

test("prose ends first: the stream waits for the scene and puts it after the prose", async () => {
  let waited = false;
  const out = await all(spliceScene(timed([[0, "Short answer.\n\n[[3D]]\n\nDone."]]), sleep(40).then(() => SCENE), { onWait: () => { waited = true; } }));
  assert.ok(waited);
  assert.ok(out.trim().endsWith(SCENE), out);
});

test("never inside another visual's block, and never a second scene if the composer drew its own", async () => {
  const twoD = '<netra-ui title="Cycle">\n\n<svg></svg>\n\n</netra-ui>';
  const out = await all(spliceScene(timed([[0, `Intro.\n\n[[3D]]\n\n${twoD.slice(0, 30)}`], [20, `${twoD.slice(30)}\n\nAfter.`]]), sleep(5).then(() => SCENE)));
  const block = out.indexOf('<netra-ui title="Cycle">'), close = out.indexOf("</netra-ui>", block);
  const at = out.indexOf(SCENE);
  assert.ok(at < block || at > close, `scene outside the 2D block: ${out}`);
  const own = '<netra-ui title="Mine" use="scene3d">{}</netra-ui>';
  const placed = [];
  const out2 = await all(spliceScene(timed([[0, `Intro.\n\n${own}\n\nAfter.`]]), sleep(20).then(() => SCENE), { onPlaced: (w) => placed.push(w) }));
  assert.ok(!out2.includes(SCENE) && placed[0] === "skipped", out2);
});

test("modeler failure: the prose stands alone and the marker is removed", async () => {
  const out = await all(spliceScene(timed([[0, "Intro.\n\n[[3D]]\n\nRest."]]), Promise.reject(new Error("down"))));
  assert.equal(out, "Intro.\n\n\n\nRest.");
  assert.equal(extractSceneBlock("Sure! Here it is:\n" + SCENE + "\nEnjoy"), SCENE);
  assert.equal(extractSceneBlock("no scene here"), null);
});

test("end to end: composer and modeler run at the same time; one scene, placed at the marker; trail shows the builder", async () => {
  const systems = [];
  const t0 = Date.now();
  const events = [];
  for await (const e of readArtifactStream(createArtifactStreamResponse({
    messages: [{ role: "user", content: "How does a centrifugal pump work? Show it in 3D" }], allowScripts: true, ensureVisual: true, review: false, review3d: 0, parallelScene: true,
    generateTextStream: async (a) => {
      systems.push(a.system);
      if (/MODELER TASK/.test(a.system)) return timed([[300, SCENE]]);
      return timed([[0, "A centrifugal pump spins an impeller that flings water outward.\n\n[[3D]]\n\n"], [150, "The casing turns that speed into pressure, which pushes water up the pipe and out through the outlet towards the tank above."], [150, "\n\nThat is why pumps are rated by head, the height they can lift water to."]]);
    },
  }))) events.push(e);
  const ms = Date.now() - t0;
  assert.equal(systems.length, 2, "one composer call and one modeler call");
  const composer = systems.find((s) => !/MODELER TASK/.test(s));
  assert.ok(/3D MODELER is building/.test(composer) && !/MUST be a 3D scene block/.test(composer), "the composer was told the model is someone else's job");
  assert.ok(ms < 600, `the two ran in parallel: ${ms}ms`);
  const scenes = events.filter((e) => e.type === "artifact_start" && e.template === "scene3d");
  assert.equal(scenes.length, 1, "exactly one 3D scene");
  const text = events.filter((e) => e.type === "message_delta").map((e) => e.delta).join("");
  assert.ok(!text.includes("[[3D]]"));
  assert.ok(events.some((e) => e.type === "stage" && e.id === "model3d" && e.status === "done"), "trail reports the builder");
});

test("live: a scene still being written streams in at the marker (the student watches it build); the prose follows, nothing lost", async () => {
  const { SceneFeed } = await import("../dist/server/index.js");
  const feed = new SceneFeed();
  const pieces = ['Sure. <netra-ui title="Pump" use="scene3d">{"parts":[', '{"id":"a","type":"box"},', '{"id":"b","type":"sphere"}]}</netra-ui> trailing'];
  (async () => { for (const p of pieces) { await sleep(25); feed.push(p); } feed.end(); })();
  const order = [];
  const composer = timed([[0, "Intro paragraph.\n\n"], [40, "[[3D]]\n\nAfter the model."], [5, "\n\nMore prose."]]);
  let out = "";
  for await (const c of spliceScene(composer, feed)) { out += c; order.push(c); }
  const block = '<netra-ui title="Pump" use="scene3d">{"parts":[{"id":"a","type":"box"},{"id":"b","type":"sphere"}]}</netra-ui>';
  assert.ok(out.includes(block), out);
  assert.ok(out.indexOf("Intro paragraph.") < out.indexOf(block) && out.indexOf(block) < out.indexOf("After the model.") && out.indexOf("More prose.") > 0, out);
  assert.ok(!out.includes("Sure.") && !out.includes("trailing") && !out.includes("[[3D]]"), "only the block, never the modeler's chatter");
  assert.ok(order.filter((c) => c.includes('"id"')).length >= 2, "the block arrived in pieces (live), not all at once");
});
