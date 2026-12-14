// Netra PartStream, generation step. Sends each prompt of a set to one model in one format and records what a person would see, when.
//
//   --format netra    the full Netra chat pipeline (createArtifactStreamResponse): flow answer, the parallel 3D builder, narration and
//                     the geometry review loop. Parts stream onto the stage as the model writes them.
//   --format threejs  the baseline: the model writes one HTML page with three.js from a CDN. Nothing can be drawn until the page is
//                     complete, so its first pixel comes when the answer ends.
//
// Usage: node run.mjs --model <id> [--format netra|threejs] [--set holdout3] [--run label] [--temperature 0] [--reasoning none]
//                     [--concurrency 3] [--only id] [--pkg path/to/netra-engine] [--base-url url] [--no-usage] [--live]
// Without --live it only lists what it would send. Records go to runs/<model>-<set>-<format>[-<run>]/<id>.json; an existing record is
// kept, so an interrupted run resumes. The key comes from PARTSTREAM_API_KEY or OPENAI_API_KEY and is never written.
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { SETS } from "./prompts.mjs";
import { arg, endpoint, loadEngine, runDir, ask, streamingChat } from "./lib.mjs";

const MODEL = arg("model"), FORMAT = String(arg("format", "netra")), SET = String(arg("set", "holdout3")), RUN = arg("run", "");
const TEMPERATURE = Number(arg("temperature", 0)), REASONING = arg("reasoning", null), CONCURRENCY = Math.max(1, Number(arg("concurrency", 3)));
const ONLY = arg("only", null), USAGE = !process.argv.includes("--no-usage");
if (!MODEL || MODEL === true) { console.error("--model is required (the model id your endpoint serves)"); process.exit(1); }
if (!SETS[SET]) { console.error(`unknown set "${SET}" (sets: ${Object.keys(SETS).join(", ")})`); process.exit(1); }
if (!["netra", "threejs"].includes(FORMAT)) { console.error('--format is "netra" or "threejs"'); process.exit(1); }

const engine = await loadEngine();
const OUT = runDir(MODEL, SET, FORMAT, RUN === true ? "" : RUN);
const THREE = engine.spec.THREE_VERSION;
const settings = { model: MODEL, set: SET, format: FORMAT, run: RUN || null, temperature: TEMPERATURE, reasoning: REASONING, engine: engine.rev, endpoint: endpoint().base.replace(/\/\/[^/@]*@/, "//") };

export const THREEJS_SYSTEM = `You build 3D models for the web.
Answer with one complete HTML document in a single \`\`\`html code block and nothing else.
Load three.js ${THREE} from https://cdn.jsdelivr.net/npm/three@${THREE}/ with an import map ("three" -> build/three.module.js, "three/addons/" -> examples/jsm/).
Model the object from three.js geometry with sensible proportions and materials, add lights, frame it with a PerspectiveCamera and OrbitControls, and animate anything the user asks to move.
The canvas fills the window and follows resizes. No external models, textures or fonts.`;

const newStats = () => ({ calls: 0, promptTokens: 0, completionTokens: 0, reportedUsage: false, errors: [], replies: [] });
const chatFor = (stats) => streamingChat({ model: MODEL, temperature: TEMPERATURE, reasoning: REASONING, stats, usage: USAGE });
const tidy = (stats) => stats.replies.map(({ t0, ...x }) => x);

/** The scene spec the viewer was given (the scene3d markup carries it, HTML-escaped, in data-spec). */
const specOfHtml = (html) => {
  const m = /data-spec="([^"]*)"/.exec(String(html ?? ""));
  if (!m) return null;
  try { return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")); } catch { return null; }
};

async function runThree(p) {
  const stats = newStats(), t0 = performance.now();
  let output = "";
  for await (const d of chatFor(stats)({ system: THREEJS_SYSTEM, messages: [{ role: "user", content: ask(p) }] })) output += d;
  const totalMs = Math.round(performance.now() - t0);
  // the page is drawable only when it is complete: its first pixel and its whole scene both come at the end of the answer
  return { ...settings, promptId: p.id, prompt: ask(p), totalMs, firstTextMs: null, firstPartMs: totalMs, firstSceneMs: totalMs, ttftMs: stats.replies[0]?.ttftMs ?? null,
    modelCalls: stats.calls, promptTokens: stats.reportedUsage ? stats.promptTokens : null, completionTokens: stats.reportedUsage ? stats.completionTokens : null, output, errors: stats.errors, replies: tidy(stats) };
}

async function runNetra(p) {
  const stats = newStats();
  const { generateTextStream, generateText } = engine.server.createModelAdapter(chatFor(stats));
  const t0 = performance.now(), at = () => Math.round(performance.now() - t0);
  const response = engine.server.createArtifactStreamResponse({
    messages: [{ role: "user", content: ask(p) }], query: ask(p), generateTextStream, generateText,
    mode: "flow", visuals: "always", followUps: true, toneMarks: true, parallelScene: true,
    allowScripts: true, allowForms: true, allowExternalFonts: true, allowVideoEmbeds: true, temperature: TEMPERATURE,
  });
  const scenes = new Map(), stages = [], errors = [], partTimes = [];
  let text = "", firstTextMs = null, sceneStartMs = null, firstPartMs = null, firstSceneMs = null;
  for await (const ev of engine.stream.readArtifactStream(response)) {
    if (ev.type === "message_delta") { text += ev.delta ?? ""; if ((ev.delta ?? "").trim()) firstTextMs ??= at(); }
    else if (ev.type === "scene_build") { for (const o of ev.ops ?? []) if (o.op === "add") { firstPartMs ??= at(); partTimes.push(at()); } }
    else if (ev.type === "artifact_start" && ev.template === "scene3d") { sceneStartMs ??= at(); scenes.set(ev.artifactId, { first: null, final: null, revisions: 0 }); }
    else if (ev.type === "artifact_done" && scenes.has(ev.artifactId)) { const s = scenes.get(ev.artifactId), snap = { html: ev.html, spec: specOfHtml(ev.html) }; s.first ??= snap; s.final = snap; firstSceneMs ??= at(); }
    else if (ev.type === "artifact_replace" && scenes.has(ev.artifactId)) { const s = scenes.get(ev.artifactId); s.final = { html: ev.html, spec: specOfHtml(ev.html) }; s.revisions++; }
    else if (ev.type === "stage") stages.push({ id: ev.id, label: ev.label, status: ev.status, detail: ev.detail });
    else if (ev.type === "error") errors.push(String(ev.message ?? ev.error ?? "error").slice(0, 300));
  }
  const scene = [...scenes.values()][0] ?? null;
  return { ...settings, promptId: p.id, prompt: ask(p), totalMs: at(), firstTextMs, sceneStartMs, firstPartMs, firstSceneMs, livePartCount: partTimes.length, partTimes: partTimes.slice(0, 400),
    modelCalls: stats.calls, promptTokens: stats.reportedUsage ? stats.promptTokens : null, completionTokens: stats.reportedUsage ? stats.completionTokens : null,
    scenes: scenes.size, revisions: scene?.revisions ?? 0, firstScene: scene?.first ?? null, finalScene: scene?.final ?? null, stages, text, errors: [...errors, ...stats.errors], replies: tidy(stats) };
}

const todo = SETS[SET].filter((p) => (!ONLY || p.id === ONLY) && !existsSync(join(OUT, `${p.id}.json`)));
console.log(`${todo.length} prompt(s): ${FORMAT}, model ${MODEL}, set ${SET}, temperature ${TEMPERATURE}, reasoning ${REASONING ?? "not sent"}, engine ${engine.rev.version} ${engine.rev.commit ?? ""} ${engine.rev.build}`);
if (!process.argv.includes("--live")) { console.log("dry run: add --live to send"); process.exit(0); }
mkdirSync(OUT, { recursive: true });
const queue = [...todo];
const worker = async () => {
  for (let p = queue.shift(); p; p = queue.shift()) {
    let rec;
    try { rec = FORMAT === "threejs" ? await runThree(p) : await runNetra(p); } catch (e) { rec = { promptId: p.id, failed: String(e?.message ?? e).slice(0, 300) }; }
    const usable = !rec.failed && (FORMAT === "threejs" ? !!rec.output : !!rec.finalScene);
    if (usable) writeFileSync(join(OUT, `${p.id}.json`), JSON.stringify({ ...rec, at: new Date().toISOString() }, null, 1));
    console.log(`${p.id.padEnd(18)} ${rec.failed ? `FAILED ${rec.failed}` : `${rec.modelCalls} call(s), first part ${rec.firstPartMs ?? "-"} ms, total ${rec.totalMs} ms${usable ? "" : " NO SCENE (not saved)"}`}`);
  }
};
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
