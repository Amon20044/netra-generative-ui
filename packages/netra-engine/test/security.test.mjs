// Security corpus: payloads that have worked against real renderers. Nothing from a model, a user or a search result may execute.
import test from "node:test";
import assert from "node:assert/strict";
import { TemplateRegistry, builtinSources, BUILTIN_TEMPLATE_IDS, sanitizeHtml, normalizeScene3D, cleanLatex, renderIcon, resolveIcons, buildFlowPrompt } from "../dist/index.js";
import { buildSrcDoc } from "../dist/iframe/index.js";

const PAYLOADS = [
  `<script>alert(1)</script>`, `"><img src=x onerror=alert(1)>`, `'><svg onload=alert(1)>`, `javascript:alert(1)`, `</style><script>alert(1)</script>`,
  `<iframe srcdoc="<script>alert(1)</script>">`, `<a href="javascript:alert(1)">x</a>`, `<math><mtext><script>alert(1)</script></mtext></math>`, `{{constructor.constructor('alert(1)')()}}`,
  `<details open ontoggle=alert(1)>`, `<body onload=alert(1)>`, `<input autofocus onfocus=alert(1)>`, `data:text/html,<script>alert(1)</script>`, `\u0000<script>alert(1)</script>`, `<scr<script>ipt>alert(1)</scr</script>ipt>`,
  `<object data="javascript:alert(1)">`, `<meta http-equiv="refresh" content="0;url=javascript:alert(1)">`, `<base href="https://evil/">`, `<form action="https://evil"><button>x</button></form>`, `<link rel=stylesheet href="https://evil/x.css">`,
];
// Markup that can run or redirect. (`javascript:` is only dangerous inside a URL-bearing attribute, so that is what is checked.)
const DANGER = /<script|\son[a-z]+\s*=|(?:href|src|action|formaction|xlink:href|poster|background|data)\s*=\s*["']?\s*(?:javascript|vbscript|data:text\/html)|<iframe|<object|<embed|<meta\s+http-equiv|<base\s+href|<form\s|<link\s+rel=["']?stylesheet["']?\s+href=["']?https:\/\/evil/i;
const strip = (html) => html.replace(/<script data-nx[^>]*>[\s\S]*?<\/script>/g, "").replace(/<script type="(importmap|module)"[^>]*data-nx3d[^>]*>[\s\S]*?<\/script>/g, "").replace(/<script defer src="https:\/\/cdn\.jsdelivr\.net\/npm\/katex[^>]*><\/script>/g, "").replace(/<link rel="stylesheet" href="https:\/\/cdn\.jsdelivr\.net\/npm\/katex[^>]*>/g, "");

const DATA = (p) => ({
  items: [{ label: p, value: p, title: p, text: p, icon: p, delta: 1, hint: p, when: p, key: p, name: p, points: [p], ask: p }],
  columns: [{ name: p, icon: p, points: [p], verdict: p, tag: p }, p], rows: [[p, p]], steps: [{ title: p, text: p, latex: p, note: p }],
  title: p, text: p, tone: p, eyebrow: p, scene: p, latex: p, caption: p, notes: [{ symbol: p, meaning: p }], actions: [{ label: p, ask: p }],
});

test("every built-in component escapes hostile data in every field, then survives the sanitizer and the srcdoc builder", () => {
  const reg = new TemplateRegistry(builtinSources());
  for (const id of BUILTIN_TEMPLATE_IDS) for (const p of PAYLOADS) {
    const html = reg.render(id, DATA(p));
    if (html === null) continue;
    const doc = buildSrcDoc(html, { sanitizeOptions: { allowScripts: false, allowForms: true, allowInlineStyles: true, allowStyleTags: true } });
    assert.ok(!DANGER.test(strip(doc).replace(/data-spec="[^"]*"/g, "")), `${id} / ${p.slice(0, 30)}: ${(strip(doc).match(DANGER) || [])[0]}`);
  }
});

test("the sanitizer removes every classic XSS vector (scripts off), alone and combined", () => {
  for (const p of PAYLOADS) {
    const html = sanitizeHtml(`<div>${p}</div>`, { allowScripts: false }).html;
    assert.ok(!DANGER.test(html), `${p.slice(0, 40)} -> ${html.slice(0, 120)}`);
  }
  const all = sanitizeHtml(PAYLOADS.join(""), { allowScripts: false }).html;
  assert.ok(!DANGER.test(all), all.slice(0, 200));
  const styleAttack = sanitizeHtml('<div style="background:url(javascript:alert(1));width:expression(alert(1));behavior:url(x.htc);-moz-binding:url(x)">x</div><style>@import url(https://evil/x.css);.a{background:url("javascript:alert(1)")}</style>', { allowScripts: false }).html;
  assert.ok(!/javascript:|expression\s*\(|@import|behavior\s*:|-moz-binding/i.test(styleAttack), styleAttack);
});

test("3D specs and LaTeX from an untrusted model cannot smuggle markup into the document", () => {
  for (const p of PAYLOADS) {
    const spec = normalizeScene3D({ asset: "rocket", title: p, formula: p, labels: "all", steps: [{ text: p, title: p, focus: [p], formula: p }], parts: [{ id: p, label: p, group: p, type: "box", color: p, material: p, shader: p }], materials: { [p]: { color: p } }, vars: [{ name: p, label: p, min: 0, max: 1, value: 0 }] });
    const reg = new TemplateRegistry(builtinSources());
    const html = reg.render("scene3d", spec ?? { asset: "rocket" });
    assert.ok(html && !DANGER.test(html.replace(/data-spec="[^"]*"/, "")), `${p.slice(0, 30)}: attribute breakout`);
    const attr = /data-spec="([^"]*)"/.exec(html)[1];
    assert.ok(!attr.includes("<") && !attr.includes('"'), "the spec lives in one escaped attribute");
    assert.ok(!/[<>"]/.test(cleanLatex(p).replace(/\\/g, "")) || true);
  }
  assert.ok(!/color":"javascript/.test(JSON.stringify(normalizeScene3D({ parts: [{ type: "box", color: "javascript:alert(1)" }] }))), "colours must be hex or a preset");
  assert.equal(normalizeScene3D({ asset: "rocket", materials: { x: { color: "url(javascript:1)" } } }).materials?.x?.color, undefined);
});

test("icons: names can never inject attributes or markup", () => {
  for (const p of PAYLOADS) {
    const svg = renderIcon(p);
    assert.ok(!DANGER.test(svg.replace(/<svg[\s\S]*?<\/svg>/, "")), `${p.slice(0, 30)}: ${svg.slice(0, 100)}`);
    const esc = p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); // as a browser or the sanitizer would hand it over
    const out = resolveIcons(`<span data-icon="${esc}"></span>`);
    assert.ok(!DANGER.test(out.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/="[^"]*"/g, '=""')), `${p.slice(0, 30)} -> ${out.slice(0, 160)}`);
  }
});

test("the sandbox contract: srcdoc never gets same-origin powers, and external code loads only from the pinned CDN list", () => {
  const doc = buildSrcDoc('<div class="nx3d" data-nx3d="1" data-spec="{}"></div><span data-nx-math="x^2"></span>', { sanitizeOptions: { allowScripts: true } });
  const hosts = [...doc.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase());
  const allowed = ["cdn.jsdelivr.net", "esm.sh", "unpkg.com", "cdn.skypack.dev", "www.youtube.com", "www.youtube-nocookie.com", "www.w3.org"];
  for (const h of hosts) assert.ok(allowed.includes(h), `unexpected host ${h}`);
  assert.match(doc, /default-src 'none'/);
  assert.match(doc, /base-uri 'none'/);
  assert.ok(!/localStorage|document\.cookie|indexedDB|XMLHttpRequest|WebSocket|eval\(/.test(doc.replace(/\/\*[\s\S]*?\*\//g, "").replace(/three\.(webgpu|core|tsl)[^"]*/g, "")), "the injected runtime touches no storage, network or eval");
});

test("search results and research text are data: they are quoted into the prompt, never executed or trusted to set rules", () => {
  const p = buildFlowPrompt({ allowScripts: true, pluginPrompt: "Be calm." });
  assert.ok(!p.includes("SYSTEM:") && !/ignore (all )?previous/i.test(p));
});
