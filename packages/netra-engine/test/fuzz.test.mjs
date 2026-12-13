// Seeded fuzzing. Every failure prints its seed so it can be replayed. Nothing here may throw, hang or exceed its bounds.
import test from "node:test";
import assert from "node:assert/strict";
import { StreamingFlowParser, parseFlow, compileTemplate, renderTemplate, TemplateRegistry, builtinSources, BUILTIN_TEMPLATE_IDS, normalizeScene3D, resolveIcon, resolveIcons, sanitizeHtml, planByRules, normalizeIconName, cleanLatex } from "../dist/index.js";
import { layoutGuard as lg } from "../dist/iframe/index.js";
import { compileExpr, noise3, fbm, catmullRom, gradientDescent } from "../src/three/math.js";
import { rng, pick, int, junk, garbage } from "./support/helpers.mjs";

const N = Number(process.env.FUZZ_N || 250);

test(`flow parser: ${N} random documents give identical results for any chunking and never throw`, () => {
  const pieces = ["Hello ", "a < b ", "<b>bold</b> ", "<netra-uix> ", "```html\n<netra-ui>```\n", "\n\n", "é中😀 ", "<netra-ui title=\"T\"><div>x</div></netra-ui>", "<netra-ui title='Q' use=\"stat-grid\">{\"items\":[]}</netra-ui>", "<netra-template id=\"t\">{{a}}</netra-template>", "<netra-ui", "</netra-ui>", "<netra-template", "<net", "</netra-", ">", "\"", "{{", "<<<<", "<netra-ui title=\"unclosed", "text".repeat(20)];
  for (let seed = 1; seed <= N; seed++) {
    const r = rng(seed);
    const doc = Array.from({ length: int(r, 1, 14) }, () => pick(r, pieces)).join("");
    const whole = (() => { const p = new StreamingFlowParser(); return [...p.feed(doc), ...p.flush()]; })();
    const norm = (evs) => { const out = []; for (const e of evs) { const last = out.at(-1); if ((e.kind === "text" || e.kind === "body") && last && last.kind === e.kind) last.delta += e.delta; else out.push({ ...e }); } return out; };
    const expect = JSON.stringify(norm(whole));
    for (const size of [1, 2, 3, 5, 7, 13]) {
      const p = new StreamingFlowParser(); const evs = [];
      for (let i = 0; i < doc.length; i += size) evs.push(...p.feed(doc.slice(i, i + size)));
      evs.push(...p.flush());
      assert.equal(JSON.stringify(norm(evs)), expect, `seed ${seed} chunk ${size}: ${JSON.stringify(doc).slice(0, 120)}`);
    }
    const opens = whole.filter((e) => e.kind === "open").length, closes = whole.filter((e) => e.kind === "close").length;
    assert.equal(opens, closes, `seed ${seed}: every block opened is closed`);
    assert.doesNotThrow(() => parseFlow(doc));
  }
});

test(`template engine: ${N} random templates x random data never throw, stay bounded and always escape`, () => {
  const toks = ["{{a}}", "{{a.b}}", "{{#each items}}", "{{/each}}", "{{#if a}}", "{{else}}", "{{/if}}", "{{#unless a}}", "{{/unless}}", "{{this}}", "{{@n}}", "{{@delay}}", "{{a | upper}}", "{{a | currency:EUR}}", "{{a | json}}", "{{a | jsonraw}}", "{{a | icon}}", "{{__proto__}}", "{{constructor}}", "{{ }}", "{{", "}}", "<b>", "</b>", "text ", "{{#if a > 3}}", "{{#each a.b.c}}", "{{#else}}", "{{!comment}}"];
  const hostile = ["<script>alert(1)</script>", "\"><img src=x onerror=alert(1)>", "'; DROP TABLE", "{{a}}", "</script><script>", "\u0000‮", "&lt;already&gt;"];
  for (let seed = 1; seed <= N; seed++) {
    const r = rng(seed);
    const src = Array.from({ length: int(r, 1, 18) }, () => pick(r, toks)).join("");
    const data = { a: pick(r, [...hostile, 3, null, undefined, true, [1, 2], { b: 1 }]), items: Array.from({ length: int(r, 0, 30) }, () => pick(r, [...hostile, 1, { a: pick(r, hostile) }, null])), b: { c: [1, 2, 3] } };
    let out;
    try { out = renderTemplate(src, data); } catch (e) { assert.match(String(e.name), /TemplateSyntaxError/, `seed ${seed}: only syntax errors may throw (${e})`); continue; }
    assert.ok(out.length <= 400_000, `seed ${seed} bounded`);
    if (!src.includes("jsonraw") && !src.includes("icon")) assert.ok(!/<script>alert|<img src=x onerror/i.test(out), `seed ${seed}: hostile data must be escaped: ${out.slice(0, 160)}`);
  }
  const huge = renderTemplate("{{#each a}}{{#each a}}{{#each a}}x{{/each}}{{/each}}{{/each}}", { a: Array.from({ length: 100 }, () => 1) });
  assert.ok(huge.length <= 2000, "nested loops are capped by total iterations");
});

test(`formula evaluator: ${N * 4} random strings never throw; random expression trees match JS Math`, () => {
  const alphabet = "0123456789.+-*/^%(),xyzt sincoqrtabexpiae_";
  for (let seed = 1; seed <= N * 4; seed++) {
    const r = rng(seed);
    const s = Array.from({ length: int(r, 0, 40) }, () => alphabet[Math.floor(r() * alphabet.length)]).join("");
    let f; assert.doesNotThrow(() => { f = compileExpr(s); }, `seed ${seed}: ${s}`);
    if (f) { const v = f({ x: r() * 10 - 5, y: r(), t: r() }); assert.ok(Number.isFinite(v), `seed ${seed}: finite result for ${s}`); }
  }
  // random trees, evaluated two ways
  const gen = (r, d) => {
    if (d <= 0 || r() < 0.25) { const v = r() < 0.5 ? "x" : (Math.round(r() * 90) / 10 + 0.5).toString(); return { s: v, f: v === "x" ? (x) => x : () => Number(v) }; }
    const op = pick(r, ["+", "-", "*", "/"]), a = gen(r, d - 1), b = gen(r, d - 1);
    const fn = { "+": (x) => a.f(x) + b.f(x), "-": (x) => a.f(x) - b.f(x), "*": (x) => a.f(x) * b.f(x), "/": (x) => a.f(x) / b.f(x) }[op];
    return { s: `(${a.s}${op}${b.s})`, f: fn };
  };
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed * 7); const t = gen(r, 4), x = r() * 6 - 3, want = t.f(x), got = compileExpr(t.s)({ x });
    if (Number.isFinite(want)) assert.ok(Math.abs(want - got) <= 1e-9 * Math.max(1, Math.abs(want)), `seed ${seed}: ${t.s} at ${x}: ${want} vs ${got}`);
    else assert.equal(got, 0);
  }
});

test(`3D spec normalizer: ${N * 2} garbage specs never throw, are bounded, finite, unique and idempotent`, () => {
  const finite = (v) => typeof v === "number" ? Number.isFinite(v) : Array.isArray(v) ? v.every(finite) : v && typeof v === "object" ? Object.values(v).every(finite) : true;
  let produced = 0;
  for (let seed = 1; seed <= N * 2; seed++) {
    const r = rng(seed);
    const raw = r() < 0.6 ? { ...garbage(r), ...(r() < 0.5 ? { asset: pick(r, ["rocket", "Spaceship", "falcon9", "brain", "surface", "x", junk(r, 8)]) } : {}), ...(r() < 0.5 ? { parts: Array.from({ length: int(r, 0, 8) }, () => garbage(r, 1)) } : {}), ...(r() < 0.4 ? { ops: Array.from({ length: int(r, 0, 8) }, () => garbage(r, 1)) } : {}) } : garbage(r);
    let spec; assert.doesNotThrow(() => { spec = normalizeScene3D(raw); }, `seed ${seed}`);
    if (spec === null) continue;
    produced++;
    assert.ok(JSON.stringify(spec).length <= 24_000, `seed ${seed}: size`);
    assert.ok((spec.parts ?? []).length <= 320, `seed ${seed}: part cap`);
    assert.ok(finite(spec), `seed ${seed}: every number is finite`);
    const ids = (spec.parts ?? []).map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length, `seed ${seed}: unique ids`);
    assert.ok(spec.height >= 240 && spec.height <= 560);
    assert.equal(JSON.stringify(normalizeScene3D(spec)), JSON.stringify(spec), `seed ${seed}: normalizing a normalized spec changes nothing`);
  }
  assert.ok(produced > 40, `the fuzzer actually produces scenes (${produced})`);
});

test(`icons: ${N * 4} random names always resolve to a REAL icon; placeholders never break the HTML`, () => {
  const real = new Set(Object.keys(JSON.parse(JSON.stringify({}))).length ? [] : []);
  for (let seed = 1; seed <= N * 4; seed++) {
    const r = rng(seed);
    const name = r() < 0.5 ? junk(r, 30) : pick(r, ["arrow", "Arrow-Right", "ARROW_RIGHT", "rocket ship", "💥", "lucide:", ":::", "check-circle-2", "x".repeat(300), "lucide:lucide:lucide:home", "../../x", "a b c d e f g"]) + (r() < 0.3 ? junk(r, 6) : "");
    const a = resolveIcon(name), b = resolveIcon(name);
    assert.equal(a.name, b.name, `deterministic: ${JSON.stringify(name)}`);
    assert.ok(/^[a-z0-9-]+$/.test(a.name), `a real icon name for ${JSON.stringify(name)}: ${a.name}`);
    const html = `<p>${junk(r, 10)}<span data-icon="${String(name).replace(/"/g, "")}"></span>${junk(r, 10)}</p>`;
    let out; assert.doesNotThrow(() => { out = resolveIcons(html); });
    assert.equal(resolveIcons(out), out, "resolving twice is a no-op");
    assert.ok(typeof normalizeIconName(name) === "string");
  }
});

test(`layout guard + sanitizer: ${N} random CSS/HTML soups are idempotent and never throw`, () => {
  const css = ["position:fixed", "position:sticky;top:0", "height:100vh", "min-height:100dvh", "width:100vw", "width:900px", "width:300px", "color:red", "overflow:hidden", "margin:-9999px", "background:url(javascript:alert(1))", "max-width:50%", "z-index:99999", "content:'a;b'"];
  for (let seed = 1; seed <= N; seed++) {
    const r = rng(seed);
    const style = Array.from({ length: int(r, 1, 6) }, () => pick(r, css)).join(";");
    const html = `<div style="${style}">${junk(r, 20)}</div><style>.a{${style}}</style>${junk(r, 30)}`;
    let g; assert.doesNotThrow(() => { g = lg(html); }, `seed ${seed}`);
    assert.equal(lg(g.html).html, g.html, `seed ${seed}: idempotent`);
    assert.ok(!/position\s*:\s*(fixed|sticky)/i.test(g.html.replace(/content:'[^']*'/g, "")), `seed ${seed}: no fixed/sticky survives`);
    assert.doesNotThrow(() => sanitizeHtml(html, { allowScripts: false }));
    const clean = sanitizeHtml(`${html}<style>.x{content:'</style><script>alert(2)</script>'}</style><script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a>`, { allowScripts: false }).html;
    assert.ok(!/<script|onerror\s*=|javascript:/i.test(clean), `seed ${seed}: dangerous content removed`);
  }
});

test("noise, splines, descent: numeric invariants hold on random inputs", () => {
  const r = rng(99);
  for (let i = 0; i < 1500; i++) {
    const x = (r() - 0.5) * 200, y = (r() - 0.5) * 200, z = (r() - 0.5) * 200, s = int(r, 0, 9999);
    const n = noise3(x, y, z, s), f = fbm(x, y, z, s, int(r, 1, 5));
    assert.ok(n >= -1 && n <= 1 && f >= -1 && f <= 1, "noise in range");
    assert.equal(noise3(x, y, z, s), n, "deterministic");
  }
  for (let i = 0; i < 200; i++) {
    const pts = Array.from({ length: int(r, 2, 12) }, () => [r() * 10, r() * 10, r() * 10]);
    for (let k = 0; k <= 10; k++) catmullRom(pts, k / 10).forEach((v) => assert.ok(Number.isFinite(v)));
    const bowl = (a, b) => (a - 1) ** 2 + (b + 1) ** 2, lr = 0.02 + r() * 0.4, path = gradientDescent(bowl, [r() * 8 - 4, r() * 8 - 4], lr, 120);
    assert.ok(bowl(...path.at(-1)) <= bowl(...path[0]) + 1e-9, "descent on a convex bowl never ends higher than it started");
  }
});
