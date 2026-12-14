// The matrix: thousands of individual, named cases generated from data tables. Every case is its own test, so a failure names the exact persona, topic, payload or offset.
import test from "node:test";
import assert from "node:assert/strict";
import {
  planByRules, decide, buildFlowPrompt, planToDirection, normalizeScene3D, SCENE3D_ASSETS, RECIPES, LEGACY_ICON_ALIASES, resolveIcon, listIcons, renderIcon,
  TemplateRegistry, builtinSources, BUILTIN_TEMPLATE_IDS, renderTemplate, sanitizeHtml, applyOps, axisAngleQuat, rotateVec, PROMPT_LIBRARY, PERSONAS, promptsFor, suggestPrompts, buildPrefill,
} from "../dist/index.js";
import { buildSrcDoc } from "../dist/iframe/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { STARTER_PROMPTS } from "../dist/client/index.js";
import { compileExpr } from "../src/three/math.js";
import { ctx, collect, chunks, assertWellFormed } from "./support/helpers.mjs";

const near = (a, b, e = 1e-4) => Math.abs(a - b) < e;
const visualsOf = async (query, model, config = {}) => collect(createArtifactStreamResponse({ messages: [{ role: "user", content: query }], ensureVisual: false, allowScripts: true, generateTextStream: async () => chunks(model, 13), ...config }));

// ================================================================= 1. library prompts (one test per prompt per check)
for (const p of PROMPT_LIBRARY) {
  test(`library[${p.id}] is well-formed`, () => {
    assert.ok(PERSONAS[p.persona], "known persona");
    assert.ok(p.prompt.length > 25 && p.prompt.length < 600, `length ${p.prompt.length}`);
    assert.ok(p.topics.length >= 3 && p.label.length <= 28 && p.hint.length <= 24 && p.emoji.length >= 1);
    assert.ok(!/undefined|\[object|\{\{|TODO/.test(p.prompt));
    assert.equal(PROMPT_LIBRARY.filter((x) => x.id === p.id).length, 1, "unique id");
  });
  test(`library[${p.id}] gets a sensible plan`, () => {
    const pl = planByRules(ctx(p.prompt, { preferences: p.body?.preferences, hasSearch: true }));
    if (p.body?.preferences?.visuals === "off" || /text only/i.test(p.prompt)) return assert.equal(pl.visual, "none");
    assert.notEqual(pl.visual, "none");
    if (p.body?.preferences?.animation === "off" || /no animations?|static/i.test(p.prompt)) { assert.equal(pl.features.motion, "none"); assert.equal(pl.features.narrate, false); }
    if (p.persona === "kid" || p.persona === "curious") assert.ok(pl.features.icons);
  });
  test(`library[${p.id}] produces a clean gated prompt`, () => {
    const pl = planByRules(ctx(p.prompt, { preferences: p.body?.preferences }));
    const prompt = buildFlowPrompt({ allowScripts: true, followUps: true, plan: pl });
    // 45K: the gated 3D answer (scene rules, design system, story and shadow guidance) is the largest
    assert.ok(prompt.length < 48_500 && !/undefined|\[object Object\]|NaN/.test(prompt));
    assert.ok(!/ignore (all )?previous/i.test(planToDirection(pl)));
  });
  test(`library[${p.id}] streams a well-formed answer for a plain-text model reply`, async () => {
    const events = await visualsOf(p.prompt, "A short, friendly answer that is just prose.");
    assertWellFormed(events, assert);
  });
}
for (const persona of Object.keys(PERSONAS)) {
  test(`persona ${persona} has chips and every chip belongs to it`, () => {
    const list = promptsFor(persona);
    assert.ok(list.length >= 4 && list.every((p) => p.persona === persona));
  });
}
test("suggestPrompts is deterministic, relevant and bounded", () => {
  for (const [q, want] of [["rocket engine thrust", "curious-rocket"], ["gradient descent learning rate", "ml-descent"], ["mitochondria atp", "health-mito"], ["pendulum period", "teacher-pendulum"], ["euler identity formula", "scientist-euler"]]) {
    const out = suggestPrompts(q, 3);
    assert.ok(out.length >= 1 && out.length <= 3); assert.equal(out[0].id, want, q);
    assert.deepEqual(suggestPrompts(q, 3).map((p) => p.id), out.map((p) => p.id));
  }
  assert.equal(buildPrefill({ visual: "none" }, "Sure"), "");
  assert.equal(buildPrefill({ visual: "static" }, "  Sure  "), "Sure");
});
for (const s of STARTER_PROMPTS) test(`starter[${s.id}] is usable`, () => { assert.ok(s.prompt.length > 40 && s.label && s.hint && s.emoji); });

// ================================================================= 2. topics x phrasings
const TOPICS3D = ["a rocket", "a spacex falcon 9 rocket", "a propeller", "a steam train", "mitochondria", "a neuron", "the human brain", "dna", "an atom", "the solar system", "a gear train", "a helicopter", "a jet engine", "a wind turbine", "a pendulum", "projectile motion", "gradient descent", "a neural network", "embeddings", "a satellite"];
const TOPICSPLAIN = ["bubble sort", "quicksort", "the tcp handshake", "photosynthesis", "the water cycle", "inflation", "a blockchain", "a rest api", "binary search", "recursion", "dijkstra's algorithm", "a mutex", "oauth", "the french revolution", "supply and demand", "a vaccine", "compound interest", "the pythagorean theorem", "a hash table", "garbage collection"];
const PHRASES = [
  ["explain how {t} works", "explain"], ["how does {t} work?", "explain"], ["walk me through {t} step by step", "explain"], ["can you show me {t}", "show"],
  ["i don't get {t}, help me understand", "explain"], ["EXPLAIN {T}!!!", "explain"], ["quick: what is {t}", "quick"], ["{t}, no animations please", "noanim"],
];
for (const t of [...TOPICS3D, ...TOPICSPLAIN]) for (const [tpl, kind] of PHRASES) {
  const q = tpl.replace("{t}", t).replace("{T}", t.toUpperCase());
  const is3d = TOPICS3D.includes(t);
  test(`topic "${q}"`, () => {
    const d = decide(ctx(q, { hasSearch: true }));
    const f = d.features;
    assert.notEqual(f.visual, "none", "a real question gets a visual");
    if (kind === "noanim") { assert.equal(f.motion, "none"); assert.equal(f.narrate, false); }
    if (kind === "quick") { assert.equal(f.narrate, false); assert.equal(f.followUps, false); }
    if (is3d && kind !== "quick") assert.equal(f.scene3d, true, "physical / spatial topics get a 3D scene");
    if (!is3d) assert.equal(f.scene3d, false, "ordinary topics do not");
    if (f.narrate) assert.notEqual(f.motion, "none");
    assert.ok(d.trace.length >= 2 && d.trace.includes("substantive"));
    const prompt = buildFlowPrompt({ allowScripts: true, followUps: true, plan: planByRules(ctx(q, { hasSearch: true })) });
    assert.equal(prompt.includes("3D SCENES"), f.scene3d, "the 3D docs appear exactly when enabled");
    assert.equal(prompt.includes("NARRATED PLAYBACK"), f.narrate && !f.scene3d && f.motion !== "none");
  });
}
for (const t of [...TOPICS3D, ...TOPICSPLAIN]) for (const [name, prefs] of [["screen-reader user", { animation: "off" }], ["text-only user", { visuals: "off" }], ["power user", { animation: "on", narrate: "on", scene3d: "on" }]]) {
  test(`preferences: ${name} on "${t}"`, () => {
    const f = decide(ctx(`explain how ${t} works`, { preferences: prefs, hasSearch: true })).features;
    if (prefs.animation === "off") { assert.equal(f.motion, "none"); assert.equal(f.narrate, false); }
    if (prefs.visuals === "off") assert.deepEqual(Object.entries(f).filter(([, v]) => v === true), []);
    if (prefs.animation === "on") assert.notEqual(f.visual, "none");
  });
}

// ================================================================= 3. multilingual and messy input
const GREETINGS = ["hola", "buenos días", "bonjour", "merci", "hallo", "danke", "ciao", "grazie", "olá", "obrigado", "namaste", "你好", "谢谢", "こんにちは", "ありがとう", "привет", "спасибо", "مرحبا", "شكرا", "안녕하세요", "merhaba", "HOLA!!", "Bonjour !"];
for (const g of GREETINGS) test(`greeting in another language stays plain: ${g}`, () => assert.equal(planByRules(ctx(g)).visual, "none"));
const EXPLAIN_ANY = ["explica cómo funciona un cohete", "explique comment fonctionne une hélice", "erkläre wie ein Gehirn funktioniert", "spiega come funziona un atomo", "como funciona uma mitocôndria", "火箭是怎么工作的", "解释一下线粒体", "ロケットの仕組みを説明して", "как работает ракета", "로켓은 어떻게 작동해?", "كيف يعمل الصاروخ؟", "roket nasıl çalışır", "explica la fotosíntesis", "कैसे काम करता है इंजन", "erklär mir die Schwerkraft"];
for (const q of EXPLAIN_ANY) test(`non-English question gets a visual: ${q}`, () => assert.notEqual(planByRules(ctx(q)).visual, "none"));
for (const [q, key] of [["explica un cohete sin animaciones", "motion"], ["explique l'atome sans animation", "motion"], ["erkläre DNA keine Animation", "motion"], ["解释大脑 不要动画", "motion"], ["solo texto: qué es la inflación", "visual"], ["nur text: was ist Inflation", "visual"], ["只要文字 解释通货膨胀", "visual"]]) {
  test(`non-English refusal is honoured: ${q}`, () => { const p = planByRules(ctx(q)); if (key === "motion") assert.equal(p.features.motion, "none"); else assert.equal(p.visual, "none"); });
}
for (const q of ["", " ", "\n", "?", "...", "!!!", "💥", "a", "ab", "x".repeat(2000), "\u0000", "<script>alert(1)</script>", "{{constructor}}", "' OR 1=1 --", "../../etc/passwd", "​", "‮explain", "𝕖𝕩𝕡𝕝𝕒𝕚𝕟 𝕣𝕠𝕔𝕜𝕖𝕥", "EXPLAIN\nHOW\tA\tROCKET\r\nWORKS"]) {
  test(`messy input never breaks the director: ${JSON.stringify(q).slice(0, 40)}`, () => {
    const p = planByRules(ctx(q, { hasSearch: true }));
    assert.ok(["none", "static", "animated"].includes(p.visual));
    assert.ok(typeof planToDirection(p) === "string" && !/undefined/.test(planToDirection(p)));
  });
}

// ================================================================= 4. formula evaluator table
const EXPRS = [
  ["1+1", {}, 2], ["2*3+4", {}, 10], ["2*(3+4)", {}, 14], ["10-4-3", {}, 3], ["100/10/5", {}, 2], ["2^10", {}, 1024], ["2^-1", {}, 0.5], ["-3^2", {}, -9], ["(-3)^2", {}, 9], ["7%3", {}, 1],
  ["pi", {}, Math.PI], ["tau/2", {}, Math.PI], ["e", {}, Math.E], ["sin(0)", {}, 0], ["cos(0)", {}, 1], ["sin(pi/2)", {}, 1], ["cos(pi)", {}, -1], ["tan(pi/4)", {}, 1], ["atan2(1,1)", {}, Math.PI / 4], ["asin(1)", {}, Math.PI / 2],
  ["acos(1)", {}, 0], ["atan(1)", {}, Math.PI / 4], ["sinh(0)", {}, 0], ["cosh(0)", {}, 1], ["tanh(0)", {}, 0], ["exp(0)", {}, 1], ["exp(1)", {}, Math.E], ["log(e)", {}, 1], ["ln(e^2)", {}, 2], ["log2(8)", {}, 3],
  ["log10(1000)", {}, 3], ["sqrt(16)", {}, 4], ["sqrt(2)^2", {}, 2], ["abs(-5)", {}, 5], ["pow(2,3)", {}, 8], ["min(3,1,2)", {}, 1], ["max(3,1,2)", {}, 3], ["floor(2.7)", {}, 2], ["ceil(2.1)", {}, 3], ["round(2.5)", {}, 3],
  ["sign(-9)", {}, -1], ["hypot(3,4)", {}, 5], ["clamp(5,0,3)", {}, 3], ["clamp(-5,0,3)", {}, 0], ["mix(0,10,0.25)", {}, 2.5], ["sigmoid(0)", {}, 0.5], ["relu(-2)", {}, 0], ["relu(2)", {}, 2], ["gauss(0,1)", {}, 1],
  ["x+y", { x: 2, y: 3 }, 5], ["x*y", { x: 2, y: 3 }, 6], ["x^2+y^2", { x: 3, y: 4 }, 25], ["sqrt(x^2+y^2)", { x: 3, y: 4 }, 5], ["a*sin(b*t)", { a: 2, b: Math.PI / 2, t: 1 }, 2], ["1/x", { x: 4 }, 0.25], ["x/0", { x: 1 }, 0], ["sqrt(-1)", {}, 0], ["log(0)", {}, 0],
  ["0.16*(x^2+y^2)+sin(1.4*x)*cos(1.4*y)*0.9", { x: 0, y: 0 }, 0], ["exp(-0.08*(x^2+y^2))", { x: 0, y: 0 }, 1], ["sin(sqrt(x^2+y^2))*2", { x: 0, y: 0 }, 0], ["cos(t)*2", { t: 0 }, 2], ["t/3", { t: 3 }, 1],
  [".5+.5", {}, 1], ["1e3", {}, 1000], ["1.5e-1*2", {}, 0.3], ["3 + 4 * 2 / ( 1 - 5 ) ^ 2", {}, 3.5], ["((((1))))", {}, 1], ["-(-(-1))", {}, -1], ["+5", {}, 5], ["2*-3", {}, -6], ["2^3^2", {}, 512], ["x", {}, 0], ["unknown*5", {}, 0],
];
for (const [src, scope, want] of EXPRS) test(`expr ${src} with ${JSON.stringify(scope)} = ${want}`, () => { const f = compileExpr(src); assert.ok(f, "compiles"); assert.ok(near(f(scope), want, 1e-9), `${f(scope)} vs ${want}`); });
for (const bad of ["alert(1)", "x;y", "foo(1)", "1+", "(1", "1)", "", "  ", "sin(", "sin()", "1 2", "x=1", "a".repeat(200), "x**2", "x<y", "x&&y", "`x`", "x?y:z", "[1]", "{x}", "'a'", "\"a\"", "1,2", "process.exit(1)", "window.x", "x.y", "x[0]", "import('x')", "while(1)", "Math.sin(1)"])
  test(`expr rejects ${JSON.stringify(bad).slice(0, 30)}`, () => assert.equal(compileExpr(bad), null));

// ================================================================= 5. icons
for (const [alias, target] of Object.entries(LEGACY_ICON_ALIASES)) test(`icon alias ${alias} -> ${target}`, () => { assert.equal(resolveIcon(alias).name, target); assert.ok(listIcons().includes(target)); assert.match(renderIcon(alias), /<svg/); });
const WORD_ICONS = { settings: "settings", search: "search", user: "user", users: "users", mail: "mail", calendar: "calendar", clock: "clock", bell: "bell", heart: "heart", star: "star", lock: "lock", key: "key", cloud: "cloud", globe: "globe", server: "server", database: "database", cpu: "cpu", terminal: "terminal", code: "code", bug: "bug", rocket: "rocket", atom: "atom", dna: "dna", brain: "brain", leaf: "leaf", sun: "sun", moon: "moon", flame: "flame", droplet: "droplet", zap: "zap", lightbulb: "lightbulb", book: "book", flag: "flag", trophy: "trophy", target: "target", map: "map", compass: "compass", camera: "camera", video: "video", mic: "mic", play: "play", pause: "pause", download: "download", upload: "upload", share: "share", link: "link", copy: "copy", check: "check", plus: "plus", minus: "minus", "arrow-up": "arrow-up", "arrow-down": "arrow-down", "chevron-right": "chevron-right", house: "house", folder: "folder", file: "file", image: "image", wifi: "wifi", battery: "battery", power: "power", wallet: "wallet", "credit-card": "credit-card", "shopping-cart": "shopping-cart", truck: "truck", package: "package", scale: "scale", gauge: "gauge", wrench: "wrench", hammer: "hammer", palette: "palette", ruler: "ruler", shield: "shield", ban: "ban", info: "info", layers: "layers", network: "network", workflow: "workflow", binary: "binary", braces: "braces", cube: "box", sunrise: "sunrise", sunset: "sunset", snowflake: "snowflake", wind: "wind", mountain: "mountain", flower: "flower", bird: "bird", fish: "fish", microscope: "microscope", telescope: "telescope", satellite: "satellite", orbit: "orbit" };
for (const [word, want] of Object.entries(WORD_ICONS)) test(`icon word "${word}" -> ${want}`, () => assert.equal(resolveIcon(word).name, want));
for (const variant of ["Rocket", "ROCKET", "rocket-icon", "icon-rocket", "lucide:rocket", "lucide/rocket", "lucide-rocket", "[lucide:rocket]", "  rocket  ", "Rocket_", "roccket", "rockett", "rockket"]) test(`icon variant ${JSON.stringify(variant)} -> rocket`, () => assert.equal(resolveIcon(variant).name, "rocket"));

// ================================================================= 6. built-in components x hostile payloads, one test each
const PAYLOADS = ["<script>alert(1)</script>", "\"><img src=x onerror=alert(1)>", "'><svg onload=alert(1)>", "javascript:alert(1)", "</style><script>alert(1)</script>", "<iframe srcdoc=\"<script>alert(1)</script>\">", "{{constructor.constructor('alert(1)')()}}", "<details open ontoggle=alert(1)>", "<body onload=alert(1)>", "data:text/html,<script>alert(1)</script>", "\u0000<script>x</script>", "<scr<script>ipt>alert(1)</scr</script>ipt>", "<object data=javascript:alert(1)>", "<meta http-equiv=refresh content=0;url=javascript:alert(1)>", "<form action=https://evil><button>x</button></form>", "&lt;script&gt;alert(1)&lt;/script&gt;", "\\u003cscript\\u003e", "%3Cscript%3Ealert(1)%3C/script%3E", "<math><mtext><script>alert(1)</script>", "a'b\"c<d>e&f"];
const DANGER = /<script|\son[a-z]+\s*=|(?:href|src|action|formaction|xlink:href|poster|background)\s*=\s*["']?\s*(?:javascript|vbscript|data:text\/html)|<iframe|<object|<embed|<meta\s+http-equiv|<base\s+href|<form\s/i;
const DATA = (p) => ({ items: [{ label: p, value: p, title: p, text: p, icon: p, delta: 1, hint: p, when: p, key: p, name: p, points: [p], ask: p }], columns: [{ name: p, icon: p, points: [p], verdict: p, tag: p }, p], rows: [[p, p]], steps: [{ title: p, text: p, latex: p, note: p }], title: p, text: p, tone: p, eyebrow: p, scene: p, latex: p, caption: p, notes: [{ symbol: p, meaning: p }], actions: [{ label: p, ask: p }], asset: "rocket" });
const reg = new TemplateRegistry(builtinSources());
for (const id of BUILTIN_TEMPLATE_IDS) PAYLOADS.forEach((p, i) => test(`component ${id} neutralises payload #${i}`, () => {
  const html = reg.render(id, DATA(p));
  if (html === null) return;
  const doc = buildSrcDoc(html, { sanitizeOptions: { allowScripts: false, allowForms: true, allowInlineStyles: true, allowStyleTags: true } }).replace(/<base target="_blank" \/>/g, "").replace(/data-spec="[^"]*"/g, "");
  assert.ok(!DANGER.test(doc), (doc.match(DANGER) || [])[0]);
}));

// ================================================================= 7. assets x invariants
for (const id of Object.keys(SCENE3D_ASSETS)) {
  const info = SCENE3D_ASSETS[id];
  test(`asset ${id}: normalises, bounded, deterministic`, () => { const a = normalizeScene3D({ asset: id }), b = normalizeScene3D({ asset: id }); assert.ok(a); assert.equal(JSON.stringify(a), JSON.stringify(b)); assert.ok(JSON.stringify(a).length < 1_000_000); assert.ok((a.parts ?? []).length <= 320); assert.ok(a.height >= 240 && a.height <= 560); });
  test(`asset ${id}: idempotent`, () => { const a = normalizeScene3D({ asset: id }); assert.equal(JSON.stringify(normalizeScene3D(a)), JSON.stringify(a)); });
  test(`asset ${id}: documented in the catalogue`, () => { assert.ok(info.summary.length > 20 && info.groups.length >= 1); assert.ok(typeof info.recipe === "boolean" || info.recipe === undefined); });
  test(`asset ${id}: accepts a custom height, quality, labels and a formula`, () => { const a = normalizeScene3D({ asset: id, height: 300, quality: "high", labels: "callout", formula: "E=mc^2" }); assert.equal(a.height, 300); assert.equal(a.quality, "high"); assert.equal(a.labels, "callout"); assert.equal(a.formula, "E=mc^2"); });
  test(`asset ${id}: steps with focus, explode, camera and vars survive`, () => { const a = normalizeScene3D({ asset: id, steps: [{ text: "x", focus: [info.groups[0]], explode: 0.5, camera: { pos: [1, 2, 3] }, vars: { a: 1 } }] }); assert.equal(a.steps.length, 1); assert.equal(a.steps[0].explode, 0.5); assert.deepEqual(a.steps[0].camera.pos, [1, 2, 3]); });
  test(`asset ${id}: its document builds with the 3D head`, () => { const spec = normalizeScene3D({ asset: id }); const html = reg.render("scene3d", spec); const doc = buildSrcDoc(html, { sanitizeOptions: { allowScripts: true } }); assert.match(doc, /data-nx3d-engine/); assert.match(doc, /three@\d+\.\d+\.\d+\/build\/three\.webgpu\.js/); });
  test(`asset ${id}: an answer using it streams well-formed`, async () => { const ev = await visualsOf("Explain how it works", `Intro sentence.\n\n<netra-ui title="x" use="scene3d">{"asset":"${id}","steps":[{"text":"look"}]}</netra-ui>\n\nOutro.`); assertWellFormed(ev, assert); assert.equal(ev.find((e) => e.type === "artifact_start").template, "scene3d"); });
  if (info.recipe) test(`recipe ${id}: every documented group exists in the built parts`, () => { const parts = normalizeScene3D({ asset: id }).parts; const groups = new Set(parts.map((p) => p.group ?? p.id)); for (const g of info.groups) assert.ok(groups.has(g), `${id} documents group "${g}"`); });
}
for (const word of ["rocket", "spaceship", "SpaceX", "falcon9", "propeller", "wind turbine", "helicopter", "locomotive", "steam-engine", "mitochondrion", "powerhouse", "nerve cell", "cerebrum", "human brain", "double helix", "molecule", "gears", "cogs", "solar system", "galaxy", "gradient descent", "optimizer", "embeddings", "latent space", "neural network", "mlp", "pendulum", "swing", "projectile", "cannon", "3d plot", "paraboloid", "system design", "architecture"]) test(`asset name "${word}" resolves to a real asset`, () => { const s = normalizeScene3D({ asset: word }); assert.ok(s, "resolved"); assert.ok(s.asset ? SCENE3D_ASSETS[s.asset] : s.parts.length > 0); });

// ================================================================= 8. operator stack parameter sweeps
const mk = (extra = {}) => ({ id: "p", type: "box", size: [1, 1, 1], ...extra });
const run = (parts, list) => applyOps(parts, list, { makePart: (r) => ({ id: String(r.id), type: r.type || "box", ...r }) });
for (const axis of ["x", "y", "z"]) for (let n = 2; n <= 16; n++) test(`radial n=${n} about ${axis}: ${n} evenly spaced parts`, () => {
  const out = run([mk({ pos: [1.5, 0.5, 0.25] })], [{ op: "radial", of: "p", count: n, axis }]);
  assert.equal(out.length, n);
  const ai = { x: 0, y: 1, z: 2 }[axis]; const r0 = Math.hypot(...[1.5, 0.5, 0.25].filter((_, k) => k !== ai));
  out.forEach((p) => { assert.ok(near(Math.hypot(...p.pos.filter((_, k) => k !== ai)), r0, 1e-3)); assert.ok(near(p.pos[ai], [1.5, 0.5, 0.25][ai], 1e-3)); });
});
for (let n = 3; n <= 16; n++) test(`ring n=${n}: equal angular spacing`, () => {
  const out = run([mk({ pos: [0, 1, 0] })], [{ op: "ring", of: "p", count: n, radius: 2, axis: "y" }]);
  const angles = out.map((p) => Math.atan2(-p.pos[2], p.pos[0])).map((a) => (a + 2 * Math.PI) % (2 * Math.PI)).sort((a, b) => a - b);
  for (let i = 1; i < n; i++) assert.ok(near(angles[i] - angles[i - 1], (2 * Math.PI) / n, 1e-3));
});
for (let n = 2; n <= 16; n++) test(`array n=${n}: linear spacing`, () => { const out = run([mk()], [{ op: "array", of: "p", count: n, offset: [1.25, 0, -0.5] }]); out.forEach((p, k) => { const pos = p.pos ?? [0, 0, 0]; assert.ok(near(pos[0], 1.25 * k)); assert.ok(near(pos[2], -0.5 * k)); }); });
for (const axis of ["x", "y", "z"]) for (const c of [-2, 0, 1.5]) test(`mirror about ${axis} at ${c}`, () => { const out = run([mk({ pos: [3, 2, 1] })], [{ op: "mirror", of: "p", axis, center: [c, c, c] }]); const i = { x: 0, y: 1, z: 2 }[axis]; assert.ok(near(out[1].pos[i], 2 * c - [3, 2, 1][i])); });
for (const [nx, nz] of [[2, 2], [3, 3], [4, 2], [5, 5], [1, 8]]) test(`grid ${nx}x${nz}`, () => assert.equal(run([mk()], [{ op: "grid", of: "p", counts: [nx, nz], spacing: [1, 1] }]).length, nx * nz));
for (let deg = 0; deg <= 360; deg += 30) test(`quaternion about y by ${deg} degrees rotates x as expected`, () => { const v = rotateVec(axisAngleQuat("y", deg), [1, 0, 0]); assert.ok(near(v[0], Math.cos((deg * Math.PI) / 180)) && near(v[2], -Math.sin((deg * Math.PI) / 180))); });
for (let b = 2; b <= 8; b++) test(`propeller with ${b} blades`, () => assert.equal(normalizeScene3D({ asset: "propeller", params: { blades: b } }).parts.filter((p) => p.group === "blades").length, b));
for (let c = 1; c <= 4; c++) test(`train with ${c} carriages`, () => assert.equal(normalizeScene3D({ asset: "train", params: { cars: c } }).parts.filter((p) => p.group === "cars").length, c));
for (let l = 3; l <= 6; l++) test(`falcon 9 with ${l} legs`, () => assert.equal(normalizeScene3D({ asset: "falcon-9", params: { legs: l } }).parts.filter((p) => p.group === "legs").length, l));
for (const id of Object.keys(RECIPES)) test(`recipe ${id} stays within the part cap`, () => assert.ok(normalizeScene3D({ asset: id }).parts.length <= 320));

// ================================================================= 9. template language table
const TPL = [
  ["{{a}}", { a: "x" }, "x"], ["{{a}}", { a: "<b>" }, "&lt;b&gt;"], ["{{a.b}}", { a: { b: 2 } }, "2"], ["{{a.b.c}}", { a: { b: { c: "z" } } }, "z"], ["{{missing}}", {}, ""], ["{{a}}", { a: null }, ""], ["{{a}}", { a: 0 }, "0"], ["{{a}}", { a: false }, "false"],
  ["{{#if a}}Y{{else}}N{{/if}}", { a: 1 }, "Y"], ["{{#if a}}Y{{else}}N{{/if}}", { a: 0 }, "N"], ["{{#if a}}Y{{else}}N{{/if}}", { a: [] }, "N"], ["{{#if a}}Y{{else}}N{{/if}}", { a: [1] }, "Y"], ["{{#unless a}}Y{{/unless}}", { a: 0 }, "Y"], ["{{#unless a}}Y{{/unless}}", { a: 1 }, ""],
  ["{{#if a > 3}}big{{else}}small{{/if}}", { a: 5 }, "big"], ["{{#if a > 3}}big{{else}}small{{/if}}", { a: 2 }, "small"], ["{{#if a >= 3}}Y{{/if}}", { a: 3 }, "Y"], ["{{#if a < 3}}Y{{/if}}", { a: 2 }, "Y"], ["{{#if a <= 3}}Y{{/if}}", { a: 4 }, ""], ["{{#if a == \"x\"}}Y{{/if}}", { a: "x" }, "Y"], ["{{#if a != \"x\"}}Y{{/if}}", { a: "y" }, "Y"],
  ["{{#each xs}}{{this}},{{/each}}", { xs: [1, 2, 3] }, "1,2,3,"], ["{{#each xs}}{{@n}}{{/each}}", { xs: ["a", "b"] }, "12"], ["{{#each xs}}{{@index}}{{/each}}", { xs: ["a", "b"] }, "01"], ["{{#each xs}}{{#if @first}}F{{/if}}{{#if @last}}L{{/if}}{{/each}}", { xs: [1, 2, 3] }, "FL"], ["{{#each xs}}{{name}}{{/each}}", { xs: [{ name: "a" }, { name: "b" }] }, "ab"],
  ["{{#each xs}}{{../y}}{{/each}}", { xs: [1], y: "q" }, ""], ["{{#each xs}}{{y}}{{/each}}", { xs: [{}], y: "outer" }, "outer"], ["{{#each xs}}{{#each this}}{{this}}{{/each}}|{{/each}}", { xs: [[1, 2], [3]] }, "12|3|"], ["{{#each o}}{{this}}{{/each}}", { o: { a: 1, b: 2 } }, "12"], ["{{#each none}}x{{/each}}", {}, ""],
  ["{{a | upper}}", { a: "hi" }, "HI"], ["{{a | lower}}", { a: "HI" }, "hi"], ["{{a | title}}", { a: "hello world" }, "Hello World"], ["{{a | number}}", { a: 1234567 }, "1,234,567"], ["{{a | number:2}}", { a: 1.5 }, "1.50"], ["{{a | currency}}", { a: 5 }, "$5.00"], ["{{a | currency:EUR}}", { a: 5 }, "€5.00"], ["{{a | percent}}", { a: 0.25 }, "25%"], ["{{a | percent}}", { a: 50 }, "50%"],
  ["{{a | compact}}", { a: 1500 }, "1.5K"], ["{{a | truncate:5}}", { a: "abcdefghij" }, "abcd…"], ["{{a | default:none}}", {}, "none"], ["{{a | default:none}}", { a: "v" }, "v"], ["{{a | join:-}}", { a: [1, 2, 3] }, "1-2-3"], ["{{a | length}}", { a: [1, 2, 3] }, "3"], ["{{a | pct}}", { a: 140 }, "100%"], ["{{a | pct}}", { a: -5 }, "0%"], ["{{a | date}}", { a: "2024-03-05" }, "Mar 5, 2024"],
  ["{{a | json}}", { a: { x: 1 } }, "{&quot;x&quot;:1}"], ["{{a | upper | truncate:3}}", { a: "abcdef" }, "AB…"], ["{{!comment}}x", {}, "x"], ["plain text", {}, "plain text"], ["", {}, ""], ["{{@delay}}", {}, ""], ["{{#each xs}}{{@delay}} {{/each}}", { xs: [1, 2] }, "0.00s 0.07s "],
  ["{{__proto__}}", {}, ""], ["{{constructor}}", {}, ""], ["{{toString}}", {}, ""], ["{{a}}", { a: "&" }, "&amp;"], ["{{a}}", { a: "\"" }, "&quot;"], ["{{a}}", { a: "'" }, "&#39;"], ["{{a}}", { a: "é中😀" }, "é中😀"],
];
for (const [src, data, want] of TPL) test(`template ${JSON.stringify(src)} with ${JSON.stringify(data)}`, () => assert.equal(renderTemplate(src, data), want));
for (const bad of ["{{#each a}}", "{{#if a}}", "{{/each}}", "{{/if}}", "{{else}}", "{{#each a}}{{/if}}", "{{#if a}}{{/each}}", "{{#unless a}}"]) test(`template syntax error ${JSON.stringify(bad)}`, () => assert.throws(() => renderTemplate(bad, {}), /TemplateSyntaxError|Unexpected|Unclosed|outside/));

// ================================================================= 10. sanitizer payloads x option sets
const OPTS = [{ allowScripts: false }, { allowScripts: true }, { allowForms: false }, { allowInlineStyles: false }, { allowStyleTags: false }, { allowSvg: false }];
OPTS.forEach((opts, oi) => PAYLOADS.forEach((p, pi) => test(`sanitizer option set #${oi} vs payload #${pi}`, () => {
  const out = sanitizeHtml(`<div>${p}</div><a href="${p.replace(/"/g, "")}">x</a><img src="${p.replace(/"/g, "")}">`, opts).html;
  assert.ok(!/onerror\s*=|onload\s*=|ontoggle\s*=|(?:href|src|action)\s*=\s*["']?\s*(?:javascript|vbscript)/i.test(out.replace(/&[a-z]+;/g, "")), out.slice(0, 160));
  if (!opts.allowScripts) assert.ok(!/<script/i.test(out), "no script tags when scripts are off");
})));

// ================================================================= 11. truncation at individual offsets
const GOOD = `Sorting compares neighbours.\n\n<netra-template id="chip">{{#each items}}<span>{{label}}</span>{{/each}}</netra-template>\n\n<netra-ui title="Bubble"><style>.a{color:red}</style><div class="nx-card">hello <b>world</b></div></netra-ui>\n\n<netra-ui title="Chips" use="chip">{"items":[{"label":"a"}]}</netra-ui>\n\n<netra-ui title="3D" use="scene3d">{"asset":"propeller","steps":[{"text":"spin","focus":["blades"]}]}</netra-ui>\n\nDone.`;
for (let cut = 0; cut <= GOOD.length; cut += 9) test(`model cut off at byte ${cut}/${GOOD.length}`, async () => { const ev = await visualsOf("Explain bubble sort", GOOD.slice(0, cut)); assertWellFormed(ev, assert); assert.equal(ev.some((e) => e.type === "error"), cut === 0); });
