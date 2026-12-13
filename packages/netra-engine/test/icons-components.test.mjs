import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveIcon, resolveIcons, renderIcon, renderIconSvg, normalizeIconName, listIcons, registerIconSet,
  LEGACY_ICON_ALIASES, buildIconCatalog,
  BUILTIN_TEMPLATES, BUILTIN_TEMPLATE_IDS, builtinSources, TemplateRegistry, renderTemplate, sanitizeHtml,
  definePlugin, registerPlugin, mergePlugins, getPluginCss, getClientTemplates, buildFlowPrompt, SCENES_CSS, MOTION_CSS, usesMotionRuntime,
} from "../dist/index.js";
import { registerLucideAll, LUCIDE_NODES } from "../dist/icons/full.js";
import { buildSrcDoc } from "../dist/iframe/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";

async function* chunks(t, n = 9) { for (let i = 0; i < t.length; i += n) yield t.slice(i, i + n); }
const collect = async (r) => { const o = []; for await (const e of readArtifactStream(r)) o.push(e); return o; };

test("icons: exact names, case/format variants and legacy aliases all resolve", () => {
  assert.deepEqual([resolveIcon("lucide:arrow-right").name, resolveIcon("ArrowRight").name, resolveIcon("[lucide:arrow-right]").name, resolveIcon("lucide/arrow-right").name, resolveIcon("lucide-arrow-right").name], Array(5).fill("arrow-right"));
  assert.equal(resolveIcon("arrow-right").exact, true);
  assert.equal(resolveIcon("alert-circle").name, "circle-exclamation-point");
  assert.equal(resolveIcon("Home").name, "house");
  assert.equal(normalizeIconName("  Check_Circle Icon "), "check-circle");
  for (const [alias, target] of Object.entries(LEGACY_ICON_ALIASES)) {
    assert.ok(listIcons().includes(target), `alias ${alias} -> ${target} must exist in the core set`);
  }
});

test("icons: the prediction layer always returns the top-1 real icon, never throws, is deterministic", () => {
  const cases = { "right-arrow": "arrow-right", "rocket-ship": "rocket", arrowrigth: "arrow-right", "sun-rise": "sunrise", "shoping-cart": "shopping-cart", piechart: "chart-pie", "neural network": "network", "hash table": "hash" };
  for (const [ask, want] of Object.entries(cases)) {
    const r = resolveIcon(ask);
    assert.equal(r.name, want, ask);
    assert.equal(r.exact, ask === want);
  }
  for (const junk of ["", "   ", "💥", "!!!", "x".repeat(500), "lucide:", "unknown-set:thing", null === 1 ? "" : "zzzzqq"]) {
    const r = resolveIcon(junk);
    assert.ok(listIcons().includes(r.name), `junk "${junk.slice(0, 12)}" -> ${r.name}`);
    assert.equal(resolveIcon(junk).name, r.name);
    assert.ok(renderIconSvg(junk).startsWith("<svg"));
  }
});

test("icons: placeholders become inline svg, in order, keep their attributes, and survive partial streams", () => {
  const html = `<p><span class="nx-icon" style="color:red" data-icon="lucide:rocket"></span> and <i data-lucide="Zap"></i></p><span data-icon="lucide:he`;
  const out = resolveIcons(html);
  assert.equal((out.match(/<svg/g) ?? []).length, 2);
  assert.match(out, /class="nx-icon" style="color:red" data-icon-name="lucide:rocket"/);
  assert.match(out, /data-icon-name="lucide:zap"/);
  assert.ok(out.endsWith('<span data-icon="lucide:he'), "unfinished tag untouched");
  assert.equal(resolveIcons("<p>no icons</p>"), "<p>no icons</p>");
  assert.match(resolveIcons('<span data-icon="made-up-thing"></span>'), /data-icon-predicted/);
  assert.match(renderIcon("rocket"), /^<span class="nx-icon" data-icon-name="lucide:rocket"><svg/);
});

test("icons: the sanitizer keeps placeholders, the srcdoc resolves them after sanitizing", () => {
  const raw = `<div><span class="nx-icon" data-icon="lucide:heart"></span><svg onload="x()"><script>1</script></svg></div>`;
  assert.ok(sanitizeHtml(raw, {}).html.includes("data-icon"));
  const doc = buildSrcDoc(raw, { sanitizeOptions: {} });
  assert.match(doc, /data-icon-name="lucide:heart"/);
  assert.ok(!doc.includes("onload"));
});

test("icons: the full set is opt-in and upgrades prediction; other libraries plug in", () => {
  const before = listIcons().length;
  assert.ok(before > 380 && before < 520, `core ships ${before} icons`);
  registerIconSet("acme", { nodes: { logo: '<circle cx="12" cy="12" r="9"/>' } });
  assert.match(renderIconSvg("acme:logo"), /<circle/);
  assert.equal(resolveIcon("acme:logo").set, "acme");
  registerLucideAll();
  assert.ok(Object.keys(LUCIDE_NODES).length > 2000);
  assert.ok(listIcons().length > 2000);
  assert.equal(resolveIcon("lucide:accessibility").exact, true);
  assert.equal(resolveIcon("lucide:accessibility").name, "accessibility");
});

test("icon catalogue is compact enough for the prompt", () => {
  // Rebuilt from the core categories regardless of what was registered.
  const catalog = buildIconCatalog();
  assert.match(catalog, /^interface: /);
  assert.ok(catalog.length < 6_000, `catalog is ${catalog.length} chars`);
  assert.match(catalog, /rocket/);
});

const SAMPLES = {
  "stat-grid": { items: [{ label: "Revenue", value: "$48.2K", delta: 0.12, icon: "dollar-sign", hint: "vs last month" }, { label: "Churn", value: "2.1%", delta: -0.03, icon: "trending-down" }] },
  "feature-cards": { items: [{ icon: "zap", title: "Fast", text: "Instant." }, { icon: "shield-check", title: "Safe", text: "Sandboxed." }] },
  steps: { items: [{ title: "Plan", text: "Decide." }, { title: "Build" }] },
  timeline: { items: [{ when: "1998", title: "Founded", text: "Garage." }, { when: "2004", title: "IPO" }] },
  compare: { columns: [{ name: "React", icon: "atom", tag: "UI", points: ["Components", "Huge ecosystem"], verdict: "Safe default." }, { name: "Vue", points: ["Gentle curve"] }] },
  callout: { tone: "warn", title: "Careful", text: "Mind the edge case." },
  chips: { items: [{ label: "Why?", ask: "Why does this work?" }, { label: "Show code" }] },
  "kv-list": { title: "Specs", items: [{ key: "CPU", value: "8 cores", icon: "cpu" }] },
  "progress-bars": { items: [{ label: "Go", value: 80, note: "daily" }, { label: "Rust", value: 35 }] },
  hero: { scene: "sunrise", eyebrow: "Morning", title: "A new day", text: "It rises.", actions: [{ label: "Tell me more", ask: "More?" }] },
  table: { columns: ["Name", "Cost"], rows: [["A", "1"], ["B", "2"]] },
  story: { steps: [{ title: "Plan", text: "Decide what to show." }, { title: "Build", text: "Let the engine draw it." }] },
  quiz: { title: "Check", questions: [{ type: "mcq", q: "Pick b", options: ["a", "b"], answer: 1, explain: "b" }, { type: "open", q: "Why?", keyPoints: ["because"] }] },
  formula: { latex: "E = mc^2", title: "Mass-energy", notes: [{ symbol: "m", meaning: "mass" }] },
  derivation: { steps: [{ latex: "ax^2+bx+c=0", note: "Start." }, { latex: "x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}", note: "Quadratic formula." }] },
  scene3d: { asset: "rocket", steps: [{ text: "It lifts off.", focus: ["engine"] }] },
  pipeline: { items: [{ title: "Client", icon: "laptop" }, { title: "Edge", icon: "globe", text: "Cache" }, { title: "Origin", icon: "server" }] },
  ui: { type: "Dashboard", kpis: [["Revenue", "$48k", 0.12]], table: { columns: ["Plan", "MRR"], rows: [["Pro", 18200]] } },
  flowchart: { title: "Pipeline", nodes: [{ id: "a", title: "Plan", icon: "map" }, { id: "b", title: "Build" }], edges: ["a>b"] },
  chart: { kind: "bar", labels: ["Q1", "Q2"], series: [{ name: "Revenue", values: [3, 5] }] },
  "data-table": { columns: ["Name", "Status"], rows: [["Northwind", "Healthy"], ["Acme", "At risk"]] },
};

test("built-in components: all twenty-one render, escape, stay inside the sanitizer and use the spacing scale", () => {
  assert.equal(BUILTIN_TEMPLATE_IDS.length, 21);
  assert.deepEqual(Object.keys(SAMPLES).sort(), [...BUILTIN_TEMPLATE_IDS].sort());
  const reg = new TemplateRegistry(builtinSources());
  assert.equal(reg.list().length, 21);
  for (const id of BUILTIN_TEMPLATE_IDS) {
    const html = reg.render(id, SAMPLES[id]);
    assert.ok(html && html.length > 80, `${id} renders`);
    assert.ok(!html.includes("{{"), `${id} leaves no placeholder`);
    const clean = sanitizeHtml(html, { allowForms: true, allowInlineStyles: true, allowStyleTags: true, allowScripts: true }).html;
    assert.ok(clean.length > html.length * 0.9, `${id} survives the sanitizer (${clean.length}/${html.length})`);
    const doc = buildSrcDoc(html, { sanitizeOptions: { allowForms: true, allowInlineStyles: true, allowStyleTags: true } });
    assert.ok(!doc.includes("data-icon="), `${id}: every icon placeholder was resolved`);
    assert.ok(BUILTIN_TEMPLATES[id].schema.startsWith("{"));
  }
  assert.match(reg.render("stat-grid", SAMPLES["stat-grid"]), /#34d399[\s\S]*#f87171/, "green up, red down");
  assert.match(reg.render("hero", SAMPLES.hero), /class="nx-scene nx-sunrise/);
  assert.match(reg.render("chips", SAMPLES.chips), /data-nx-action="ask" data-nx-text="Why does this work\?"/);
  assert.match(reg.render("table", SAMPLES.table), /<td>2<\/td>/);
  assert.match(reg.render("callout", { tone: "danger", text: "<b>x</b>" }), /--tone:#f87171[\s\S]*&lt;b&gt;x&lt;\/b&gt;/);
});

test("scenes + actions: sunrise exists, runtime handles declarative actions and ships only where it is used", () => {
  assert.match(SCENES_CSS, /\.nx-sunrise/);
  assert.match(MOTION_CSS, /nx-sun-rise/);
  assert.match(MOTION_CSS, /\[data-nx-action="tab"\]/);
  assert.ok(usesMotionRuntime('<button data-nx-action="ask">x</button>'));
  const doc = buildSrcDoc('<button data-nx-action="copy" data-nx-value="1">c</button>', { sanitizeOptions: { allowScripts: true, allowForms: true } });
  assert.match(doc, /data-nx-runtime/);
  assert.match(doc, /netra-artifact:action/);
  const noJs = buildSrcDoc('<button data-nx-action="ask">x</button>', { sanitizeOptions: { allowScripts: false, allowForms: true } });
  assert.ok(!noJs.includes("data-nx-runtime"), "no runtime without scripts");
  const kept = sanitizeHtml('<button type="button" data-nx-action="tab" data-nx-group="g" data-nx-target="#a">A</button><div id="a" hidden>p</div>', { allowForms: true }).html;
  assert.match(kept, /data-nx-action="tab"/);
  assert.match(kept, /hidden/);
});

test("plugins extend components, css, icons and prompt as data", async () => {
  const plugin = definePlugin({
    name: "acme",
    prompt: "Speak calmly.",
    css: ":where(.acme-pill){border-radius:999px}",
    templates: { "acme-badge": '<span class="acme-pill">{{text}}</span>' },
    templateDocs: { "acme-badge": '{"text"}: a pill' },
    iconSets: { acme: { nodes: { mark: '<path d="M2 2h20"/>' } } },
  });
  assert.throws(() => definePlugin({ name: "Bad Name" }), /Invalid plugin name/);
  registerPlugin(plugin);
  assert.match(getPluginCss(), /acme-pill/);
  assert.equal(getClientTemplates()["acme-badge"], '<span class="acme-pill">{{text}}</span>');
  assert.equal(renderTemplate(getClientTemplates()["acme-badge"], { text: "hi" }), '<span class="acme-pill">hi</span>');
  assert.match(renderIconSvg("acme:mark"), /M2 2h20/);
  assert.match(buildSrcDoc('<div class="nx-card acme-pill">x</div>'), /data-nx-plugins/);
  assert.deepEqual(mergePlugins([plugin]).docs, ['- acme-badge {"text"}: a pill']);

  let system = "";
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "say hi" }], ensureVisual: false, plugins: [plugin],
    generateTextStream: async (a) => { system = a.system; return chunks('<netra-ui title="P" use="acme-badge">{"text":"hello"}</netra-ui>'); },
  }));
  assert.match(system, /PROJECT RULES:\nSpeak calmly\./);
  assert.match(system, /acme-badge/);
  assert.match(events.find((e) => e.type === "artifact_done").html, /acme-pill">hello/);
});

test("flow prompt: icons, built-ins, interaction and alignment are taught; follow-ups are opt-in", () => {
  const p = buildFlowPrompt({ allowScripts: true });
  for (const needle of ["ICONS (Lucide", "BUILT-IN COMPONENTS", "feature-cards", "PICK BY JOB", "live calculator", "RECIPES to mix", "INTERACTION", "data-nx-action=\"tab\"", "nx-justify-start\\|center\\|between", "nx-cols-2\\|3\\|4", "nx-items-start\\|center", "rocket"]) assert.match(p, new RegExp(needle.replace(/[()]/g, "\\$&").replace(/\\\\\|/g, "\\|")));
  assert.ok(!p.includes("FOLLOW-UPS"));
  assert.match(buildFlowPrompt({ followUps: true }), /FOLLOW-UPS[\s\S]*use="chips"/);
  assert.ok(!buildFlowPrompt({ icons: false }).includes("ICONS (Lucide"));
  assert.ok(!buildFlowPrompt({ builtins: false }).includes("BUILT-IN COMPONENTS"));
  // every feature on (the director normally gates most of it off): rules + design system + icons + 3D + quiz + story + the 2D UI
  // catalogue. Planned prompts never carry both 3D and the 2D catalogue; test/matrix.test.mjs holds those to 48.5K.
  assert.ok(buildFlowPrompt({ allowScripts: true }).length < 62_500, `prompt is ${buildFlowPrompt({ allowScripts: true }).length} chars`);
});

test("end to end: a built-in component renders from JSON with zero markup tokens", async () => {
  const model = 'Three numbers matter.\n\n<netra-ui title="Key numbers" use="stat-grid">{"items":[{"label":"Latency","value":"42ms","icon":"gauge"},{"label":"Errors","value":"0.1%","delta":-0.4,"icon":"bug"}]}</netra-ui>\n\nWatch the second.';
  const events = await collect(createArtifactStreamResponse({ messages: [{ role: "user", content: "show numbers" }], ensureVisual: false, generateTextStream: async () => chunks(model, 6) }));
  const done = events.find((e) => e.type === "artifact_done");
  assert.match(done.html, /42ms/);
  assert.match(done.html, /nx-icon-box/);
  assert.equal(events.find((e) => e.type === "artifact_start").template, "stat-grid");
  assert.equal(events.filter((e) => e.type === "template_define").length, 0, "built-ins are never re-sent");
});
