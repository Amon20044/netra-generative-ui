import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  normalizeScene3D, normalizeScene3DReport, predictAsset, SCENE3D_ASSETS, THREE_VERSION, threeImportMap, configureThree, getThreeConfig,
  uses3D, build3dHead, THREE_ENGINE_SOURCE, THREE_CSS, registerEngineExtension,
  planByRules, buildFlowPrompt, TemplateRegistry, builtinSources, sanitizeHtml,
} from "../dist/index.js";
import { buildSrcDoc } from "../dist/iframe/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";
import { assertWellFormed, finalSceneData } from "./support/helpers.mjs";

const ctx = (query, extra = {}) => ({ query, turns: 0, hasData: false, hasTemplates: false, visuals: "always", ...extra });
async function* chunks(t, n = 9) { for (let i = 0; i < t.length; i += n) yield t.slice(i, i + n); }
const collect = async (r) => { const o = []; for await (const e of readArtifactStream(r)) o.push(e); return o; };

test("engine source: asset library matches the catalogue, ESM imports are the pinned WebGPU build, no eval", () => {
  for (const id of Object.keys(SCENE3D_ASSETS).filter((k) => !SCENE3D_ASSETS[k].recipe)) assert.ok(THREE_ENGINE_SOURCE.includes(`A["${id}"]`) || THREE_ENGINE_SOURCE.includes(`A.${id} =`), `engine implements ${id}`);
  assert.match(THREE_ENGINE_SOURCE, /from "three"/);
  assert.match(THREE_ENGINE_SOURCE, /import\("three\/tsl"\)/, "TSL loads lazily, only for scenes that use a shader");
  assert.ok(!/^import .* from "three\/tsl"/m.test(THREE_ENGINE_SOURCE), "no static TSL import on the critical path");
  assert.match(THREE_ENGINE_SOURCE, /WebGPURenderer/);
  assert.match(THREE_ENGINE_SOURCE, /alpha: true/);
  assert.ok(!/\beval\s*\(|new Function\s*\(|document\.write/.test(THREE_ENGINE_SOURCE));
  for (const shader of ["fresnel-glow", "atmosphere", "hologram", "heat", "flame", "toon"]) assert.ok(THREE_ENGINE_SOURCE.includes(`registerShader("${shader}"`), shader);
  assert.match(readFileSync(new URL("../src/three/engine.js", import.meta.url), "utf8"), /NX3D\.registerAsset/);
});

test("import map: latest pinned Three.js on a trusted CDN; configureThree only accepts safe values", () => {
  const map = JSON.parse(threeImportMap());
  assert.match(map.imports.three, new RegExp(`three@${THREE_VERSION.replace(/\./g, "\\.")}/build/three\\.webgpu\\.js$`));
  assert.match(map.imports["three/tsl"], /three\.tsl\.js$/);
  assert.match(map.imports["three/addons/"], /examples\/jsm\/$/);
  configureThree({ cdn: "https://evil.example.com/npm" });
  configureThree({ version: "latest" });
  assert.equal(getThreeConfig().cdn, "https://cdn.jsdelivr.net/npm");
  assert.equal(getThreeConfig().version, THREE_VERSION);
  configureThree({ version: "0.186.0", cdn: "https://unpkg.com" });
  assert.match(threeImportMap(), /unpkg\.com\/three@0\.186\.0/);
  configureThree({ version: THREE_VERSION, cdn: "https://cdn.jsdelivr.net/npm" });
});

test("normalizeScene3D: predicts assets, clamps numbers, drops junk, bounds everything", () => {
  assert.equal(predictAsset("spaceship"), "rocket");
  assert.equal(predictAsset("Solar System"), "solar-system");
  assert.equal(predictAsset("gears"), "gear-train");
  assert.equal(predictAsset("system design"), "system");
  assert.equal(predictAsset("system design diagram"), undefined, "an asset is an id or a listed alias, never a guess from words");
  assert.equal(predictAsset("zzz"), undefined);
  const s = normalizeScene3D({ asset: "spaceship", height: 9999, labels: "all", view: "weird", steps: [{ text: "go", focus: "Engine", explode: 5, ms: 1 }, { nope: true }] });
  assert.equal(s.asset, "rocket");
  assert.equal(s.height, 560);
  assert.equal(s.view, undefined);
  assert.equal(s.labels, "all");
  assert.deepEqual(s.steps, [{ text: "go", focus: ["engine"], explode: 1, ms: 1500 }]);
  assert.equal(normalizeScene3D({ parts: [{ id: "A B!", type: "teapot" }, null, 5] }), null, "an unknown shape is dropped, never drawn as a sphere");
  const junk = normalizeScene3DReport({ parts: [{ id: "A B!", type: "sphere", size: [1e9, "x", -4], pos: [1, 2], color: "javascript:alert(1)", shader: "evil", material: "metal", position: [1, 2, 3], anim: { type: "spin", speed: 999 } }, null, 5] });
  const said = junk.repairs.map((r) => r.message).join("\n");
  for (const re of [/"pos" must be/, /"size" must be/, /"color": "javascript:alert\(1\)" is not a colour/, /"shader": "evil" is not a shader/, /"position" is not a part property/, /"anim.speed": 999 is outside its range, so 20 was used/, /part #2 is not an object/]) assert.match(said, re);
  const parts = junk.spec;
  assert.equal(parts.parts.length, 1);
  assert.equal(parts.parts[0].id, "a-b");
  assert.equal(parts.parts[0].type, "sphere");
  assert.deepEqual(parts.parts[0].size, [80, 1, 0.001]);
  assert.equal(parts.parts[0].pos, undefined);
  assert.equal(parts.parts[0].color, undefined);
  assert.equal(parts.parts[0].shader, undefined);
  assert.equal(parts.parts[0].anim.speed, 20);
  assert.equal(normalizeScene3D({}), null);
  assert.equal(normalizeScene3D("not json"), null);
  assert.equal(normalizeScene3D({ parts: Array.from({ length: 500 }, (_, i) => ({ id: "p" + i, type: "box", pos: [i * 0.5, 0, 0] })) }).parts.length, 320);
  assert.equal(normalizeScene3D({ parts: Array.from({ length: 5 }, (_, i) => ({ id: "p" + i, type: "box" })) }).parts.length, 5, "what is written is built: identical parts are flagged by the inspector, not merged");
  const sys = normalizeScene3D({ asset: "system", params: { nodes: [{ id: "A", label: "<b>Client</b>", kind: "client" }, { id: "B", kind: "nope" }], edges: [["a", "b"], ["a", "ghost"]] } });
  assert.deepEqual(sys.params.edges, [["a", "b"]]);
  assert.equal(sys.params.nodes[1].kind, "service");
  assert.equal(normalizeScene3D({ nodes: [{ id: "x" }, { id: "y" }], edges: [["x", "y"]] }).asset, "system");
});

test("scene3d component: normalised before render, escaped into one attribute, round-trips through the sanitizer", () => {
  const reg = new TemplateRegistry(builtinSources());
  assert.equal(reg.render("scene3d", { nothing: true }), null, "no scene, no block");
  const html = reg.render("scene3d", { asset: "rocket", title: 'a "quoted" <title>', steps: [{ text: "go", focus: ["engine"] }] });
  assert.match(html, /^<div class="nx3d" data-nx3d="1" data-spec="/);
  assert.ok(!html.includes('<title>'), "markup in the spec is escaped");
  const clean = sanitizeHtml(html, { allowScripts: true, allowInlineStyles: true }).html;
  assert.match(clean, /data-nx3d/);
  assert.match(clean, /data-spec="/);
  const spec = JSON.parse(clean.match(/data-spec="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
  assert.equal(spec.asset, "rocket");
  assert.equal(spec.steps[0].focus[0], "engine");
});

test("srcdoc: 3D head (import map, CSP, engine, css) only when scripts are allowed and a scene exists", () => {
  const html = '<div class="nx3d" data-nx3d="1" data-spec="{&quot;asset&quot;:&quot;rocket&quot;}"></div>';
  const doc = buildSrcDoc(html, { sanitizeOptions: { allowScripts: true } });
  assert.match(doc, /<script type="importmap" data-nx3d-map>/);
  assert.match(doc, /data-nx3d-engine/);
  assert.match(doc, /Content-Security-Policy/);
  assert.match(doc, /script-src 'unsafe-inline' 'wasm-unsafe-eval' https:\/\/esm\.sh/);
  assert.match(doc, /data-nx-runtime/, "story runtime ships for narrated steps");
  assert.ok(doc.indexOf("data-nx-guard") < doc.indexOf("data-nx3d-engine"));
  assert.ok(!buildSrcDoc(html, { sanitizeOptions: { allowScripts: false } }).includes("data-nx3d-engine"), "no scripts, no engine");
  assert.ok(!buildSrcDoc("<p>plain</p>", { sanitizeOptions: { allowScripts: true } }).includes("data-nx3d-engine"));
  assert.ok(uses3D(html) && !uses3D("<div></div>"));
  assert.match(THREE_CSS, /\.nx3d-stage/);
  registerEngineExtension('window.NX3D.registerAsset("acme-bolt", () => ({ parts: [] }));');
  assert.match(build3dHead(), /acme-bolt/);
});

test("director: 3D only for physical or system topics, never when refused, narrated on 'explain'", () => {
  const rocket = planByRules(ctx("Explain how a rocket works"));
  assert.equal(rocket.features.scene3d, true);
  assert.equal(rocket.features.narrate, true);
  assert.equal(rocket.intent, "model3d");
  assert.match(rocket.form, /3D scene/);
  assert.equal(planByRules(ctx("system design of a URL shortener")).features.scene3d, true);
  assert.equal(planByRules(ctx("Why is the sky blue?")).features.scene3d, false);
  assert.equal(planByRules(ctx("Explain how bubble sort works")).features.scene3d, false);
  assert.equal(planByRules(ctx("Explain how a rocket works, no 3d")).features.scene3d, false);
  assert.equal(planByRules(ctx("Explain how a rocket works", { preferences: { scene3d: "off" } })).features.scene3d, false);
  assert.equal(planByRules(ctx("rocket", { preferences: { scene3d: "on" } })).features.scene3d, true);
  assert.equal(planByRules(ctx("hi")).features.scene3d, false);
  assert.equal(planByRules(ctx("Explain a rocket, quick")).features.narrate, false);
});

test("prompt: the 3D section appears only when the director enabled it, and replaces the story docs", () => {
  const withScene = buildFlowPrompt({ allowScripts: true, plan: planByRules(ctx("Explain how a rocket works")) });
  assert.match(withScene, /3D SCENES/);
  assert.match(withScene, /use="scene3d"/);
  assert.match(withScene, /lathe/);
  assert.match(withScene, /rocket: /);
  assert.ok(!withScene.includes("NARRATED PLAYBACK"), "the 3D steps replace NX.story");
  const without = buildFlowPrompt({ allowScripts: true, plan: planByRules(ctx("Why is the sky blue?")) });
  assert.ok(!without.includes("3D SCENES") && !without.includes("lathe"));
  assert.ok(!buildFlowPrompt({ allowScripts: false, plan: planByRules(ctx("Explain how a rocket works")) }).includes("3D SCENES"), "3D needs scripts");
  assert.match(buildFlowPrompt({ allowScripts: true, pluginPrompt: "Use our brand voice." }), /PROJECT RULES:\nUse our brand voice\./);
});

test("end to end: a scene block is rendered deterministically, normalised and sent as a template-backed visual", async () => {
  const model = 'A rocket works by Newton\'s third law.\n\n<netra-ui title="Rocket" use="scene3d">{"asset":"spaceship","steps":[{"title":"Thrust","text":"Gas goes down, rocket goes up.","focus":["Engine"]}]}</netra-ui>\n\nTry exploding it.';
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "Explain how a rocket works" }], ensureVisual: false, allowScripts: true, instructions: "Always mention Newton.",
    generateTextStream: async (a) => { assert.match(a.system, /3D SCENES/); assert.match(a.system, /Always mention Newton\./); return chunks(model, 11); },
  }));
  assert.equal(events.find((e) => e.type === "plan").plan.features.scene3d, true);
  const start = events.find((e) => e.type === "artifact_start");
  assert.equal(start.template, "scene3d");
  assert.equal(start.data.live, true);
  const final = events.filter(e => e.type === "scene_build").flatMap(e=>e.ops).at(-1);
  assert.equal(final.op,"set");
  assert.equal(final.spec.asset, "rocket", "asset name predicted from 'spaceship'");
  assert.deepEqual(final.spec.steps[0].focus, ["engine"]);
  const done = events.find((e) => e.type === "artifact_done");
  assert.match(done.html, /data-nx3d/);
});

test("mirror ops keep their negative scale end to end (the engine clamps magnitude, never the sign)", () => {
  const robot = normalizeScene3D({ asset: "robot" });
  const arms = robot.parts.filter((p) => p.group === "arms");
  assert.ok(arms.some((p) => p.pos[0] < 0) && arms.some((p) => p.pos[0] > 0), "both arms exist");
  assert.ok(robot.parts.some((p) => Array.isArray(p.scale) && p.scale[0] < 0), "a mirrored copy carries a negative scale");
  assert.match(THREE_ENGINE_SOURCE, /n < 0 \? -1 : 1\) \* clamp\(Math\.abs\(n\)/, "engine preserves the sign");
  for (const id of ["car", "airplane", "chair", "train"]) {
    const s = normalizeScene3D({ asset: id });
    assert.ok(s.parts.some((p) => Array.isArray(p.scale) && p.scale.some((v) => v < 0)), `${id} uses mirrored parts`);
  }
});

test("everyday assets exist, resolve from synonyms, and the director sends them to 3D", () => {
  for (const [word, id] of [["automobile", "car"], ["sedan", "car"], ["cottage", "house"], ["pine", "tree"], ["stool", "chair"], ["android", "robot"], ["jet", "fighter-jet"], ["f-16", "fighter-jet"], ["boeing", "airplane"], ["vsepr", "molecule"]]) assert.equal(predictAsset(word), id, word);
  for (const q of ["make me a 3D robot", "create a 3D car", "explain how an airplane flies", "3D model of a house"]) assert.equal(planByRules(ctx(q)).features.scene3d, true, q);
});

test("an unusable 3D scene is never replaced by a guessed asset: it says so", async () => {
  const run = async (model, query) => collect(createArtifactStreamResponse({ messages: [{ role: "user", content: query }], ensureVisual: false, allowScripts: true, generateTextStream: async () => chunks(model, 11) }));
  const a = await run('Sure. <netra-ui title="A car" use="scene3d">{"parts":"junk"}</netra-ui> Done.', "create a 3D car");
  assert.match(a.find((e) => e.type === "artifact_done").html, /could not build that 3D model/, "the request says car, but no car is substituted");
  assert.ok(!a.some((e) => e.type === "artifact_done" && /data-spec="[^"]*wheels/.test(e.html)));
  const b = await run('Hello <netra-ui title="Qwertyuiop" use="scene3d">{"nothing":true}</netra-ui>', "show me a 3D qwertyuiop");
  assert.match(b.find((e) => e.type === "artifact_done").html, /could not build that 3D model/);
  assertWellFormed(a, assert); assertWellFormed(b, assert);
});

test("3D load path: preloads in parallel, WebGL on phones, a deadline with fallback, a visible loading state, and a retry", () => {
  const html = '<div class="nx3d" data-nx3d="1" data-spec="{&quot;parts&quot;:[{&quot;type&quot;:&quot;sphere&quot;,&quot;shader&quot;:&quot;atmosphere&quot;}]}"></div>';
  const doc = buildSrcDoc(html, { sanitizeOptions: { allowScripts: true } });
  assert.match(doc, /<link rel="modulepreload" href="https:\/\/cdn\.jsdelivr\.net\/npm\/three@[\d.]+\/build\/three\.webgpu\.js" crossorigin>/);
  assert.match(doc, /three\.core\.js/, "core is preloaded so webgpu -> core is not serial");
  assert.match(doc, /modulepreload[^>]*three\.tsl\.js/, "a scene that names a shader preloads TSL");
  // No list of asset names decides the preload: an asset that uses a shader inside loads TSL on demand.
  const named = buildSrcDoc('<div class="nx3d" data-nx3d="1" data-spec="{&quot;asset&quot;:&quot;rocket&quot;}"></div>', { sanitizeOptions: { allowScripts: true } });
  assert.ok(!/modulepreload[^>]*three\.tsl\.js/.test(named), "an asset name alone does not preload TSL");
  assert.match(THREE_ENGINE_SOURCE, /q\.shader && NX3D\.shaders\[q\.shader\]\)\) await ensureTSL\(\)/, "parts with a shader load TSL before they are built");
  assert.ok(doc.indexOf("modulepreload") < doc.indexOf('type="importmap"'), "hints come before the import map so downloads start immediately");
  const plain = buildSrcDoc('<div class="nx3d" data-nx3d="1" data-spec="{&quot;asset&quot;:&quot;pendulum&quot;}"></div>', { sanitizeOptions: { allowScripts: true } });
  assert.ok(!/modulepreload[^>]*three\.tsl\.js/.test(plain), "a scene without shaders never preloads TSL");
  assert.match(THREE_ENGINE_SOURCE, /iPhone\|iPad\|iPod\|Android/);
  assert.match(THREE_ENGINE_SOURCE, /const want = spec\.renderer === "webgpu" \? "webgpu" : "webgl"/, "WebGL2 is the default backend");
  assert.match(THREE_ENGINE_SOURCE, /forceWebGL/);
  assert.match(THREE_ENGINE_SOURCE, /renderer init timed out/);
  assert.match(THREE_ENGINE_SOURCE, /nx3d-loading/);
  assert.match(THREE_ENGINE_SOURCE, /Try again/);
  assert.match(THREE_CSS, /nx3d-pulse/);
  assert.equal(normalizeScene3D({ asset: "rocket", renderer: "webgl" }).renderer, "webgl");
  assert.equal(normalizeScene3D({ asset: "rocket", renderer: "nonsense" }).renderer, undefined);
});

test("heart and car-collision assets: catalogued, resolvable from synonyms, planned as 3D, toon look by default", () => {
  for (const [w, id] of [["human-heart", "heart"], ["aorta", "heart"], ["car-crash", "collision"], ["momentum", "collision"], ["elastic", "collision"]]) assert.equal(predictAsset(w), id, w);
  const h = normalizeScene3D({ asset: "heart" });
  for (const g of ["left-ventricle", "right-ventricle", "atria", "aorta", "pulmonary", "venae-cavae", "coronary", "blood"]) assert.ok(h.parts.some((p) => p.group === g), `heart has ${g}`);
  assert.ok(h.parts.some((p) => p.anim && /^(pulse|beat)$/.test(p.anim.type)), "it beats");
  const c = normalizeScene3D({ asset: "collision", params: { m1: 99999, restitution: 5, v2: -3 } });
  assert.equal(c.params.m1, 5000); assert.equal(c.params.restitution, 1); assert.equal(c.params.v2, -3);
  for (const q of ["show me the human heart", "explain car collision physics", "what is conservation of momentum in a crash test"]) assert.equal(planByRules(ctx(q)).features.scene3d, true, q);
  assert.equal(normalizeScene3D({ asset: "rocket" }).look, undefined, "toon is the default look");
  assert.equal(normalizeScene3D({ asset: "rocket", look: "realistic" }).look, "realistic");
  assert.match(THREE_ENGINE_SOURCE, /MeshToonNodeMaterial/);
  assert.match(THREE_ENGINE_SOURCE, /isOutline/);
  assert.match(THREE_ENGINE_SOURCE, /A\.collision/);
  assert.match(THREE_ENGINE_SOURCE, /nx-reduce/);
});

test("a dropped modifier list says why: edit wins, the type takes none, or the list was not valid", () => {
  const why = (part) => normalizeScene3DReport({ parts: [part] }).repairs.filter((r) => /"modifiers"/.test(r.message)).map((r) => r.message);
  assert.match(why({ id: "tray", type: "box", size: [1, 0.5, 1], modifiers: [{ mod: "round", r: 0.05 }], edit: [{ op: "inset", faces: { normal: "+y" }, amount: 0.1 }] })[0], /do not combine with "edit"/);
  assert.match(why({ id: "pot", type: "lathe", points: [[0, 0], [1, 0], [1, 1], [0, 1]], modifiers: [{ mod: "round", r: 0.05 }] })[0], /do not apply to a lathe/);
  assert.match(why({ id: "cube", type: "box", size: [1, 1, 1], modifiers: [{ mod: "melt" }, { mod: "round", r: 0.05 }] })[0], /1 of 2 were not valid/);
  assert.deepEqual(why({ id: "cube", type: "box", size: [1, 1, 1], modifiers: [{ mod: "round", r: 0.05 }] }), []);
});
