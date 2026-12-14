// Chrome render harness for the recorded outputs (no key needed). Imports competitor packages to build the page inputs,
// so run with the key stripped:  env -u OPENCODE_API_KEY node benchmarks/headtohead/scripts/render.mjs
// Playwright from the repo root, channel "chrome". Every request to http(s) is aborted (network blocked).
// Viewport 360 px wide (overflow test) for every record. Writes results/render.json and results/screenshots/*.png
// (screenshots show model output, so they are git-ignored and stay out of the public repository).
// Scope: json-render (shadcn) and OpenUI Lang use their official React renderers. Netra flow renders its HTML <netra-ui>
// blocks through buildSrcDoc. Netra JSON-component blocks (use="compare" etc.) are NOT rendered: the built-in component
// renderer is app code outside the package, so those records get rendered=null with that reason. The HTML control is
// the fenced HTML from the output, or the whole output if there is no fence.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { RAW, RESULTS, ROOT, SANDBOX, REPO, LIVE_FORMATS, slug } from "./common.mjs";

const sreq = createRequire(join(SANDBOX, "package.json"));
const core = await import(sreq.resolve("@json-render/core"));
const flowParser = await import(pathToFileURL(join(REPO, "packages/netra-engine/dist/artifacts/flowParser.js")).href);
const srcdocMod = await import(pathToFileURL(join(REPO, "packages/netra-engine/dist/iframe/iframeSrcDoc.js")).href);
const uikit = await import(pathToFileURL(join(REPO, "packages/netra-engine/dist/uikit/index.js")).href);
const templates = await import(pathToFileURL(join(REPO, "packages/netra-engine/dist/index.js")).href);
// the reader the app uses for a block body: it repairs what a model gets slightly wrong, and rejects a cut-off body
const { parseBlockJson } = await import(pathToFileURL(join(REPO, "packages/netra-engine/dist/server/createFlowStream.js")).href);
const registry = new templates.TemplateRegistry(templates.builtinSources());
/** A JSON component block drawn by the package itself: use="ui" (or a bare spec with a type) through renderUi, a named template through the registry. */
function netraJsonBlock(seg) {
  const data = parseBlockJson(seg.content);
  if (data === undefined) return null;
  const use = seg.attrs?.use;
  try {
    if (!use || use === "ui") return uikit.renderUi(data);
    if (registry.has(use)) return registry.render(use, data);
  } catch { return null; }
  return null;
}
const pw = createRequire(join(REPO, "package.json"))("playwright");
const BUNDLES = join(ROOT, "bundles");
const SHOTS = join(RESULTS, "screenshots");
const VIEW = { width: 360, height: 800 };
// Pictures are taken once the page has settled: every finite CSS animation or transition has finished (capped at
// SETTLE_CAP_MS), then a short pause. Endless animations (spinners, pulses) are not waited for. Same rule for every format.
const SETTLE_CAP_MS = 5000, SETTLE_PAUSE_MS = 300;
const jsonLiteral = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028");

/** Returns { html, note } or { html: null, note } when the record cannot be rendered. */
export function pageFor(rec) {
  const { format, output } = rec;
  if (format === "html-control") {
    const fence = /```(?:html)?\s*\n([\s\S]*?)(?:```|$)/i.exec(output);
    const body = fence ? fence[1] : output;
    const html = /<html|<!doctype/i.test(body) ? body : `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${body}</body></html>`;
    return { html, note: fence ? "fenced html extracted" : "no fence; whole output used" };
  }
  if (format === "netra-flow" || format === "netra-ui") {
    const segs = flowParser.parseFlow(output).filter((s) => s.type === "ui");
    if (!segs.length) return { html: null, note: "no <netra-ui> block" };
    let unrendered = 0;
    const parts = segs.map((s) => {
      if (!/^\s*[{[]/.test(s.content)) return s.content;
      const html = netraJsonBlock(s);
      if (html == null) unrendered++;
      return html ?? "";
    });
    const raw = parts.filter(Boolean).join("\n");
    if (!raw) return { html: null, note: `${unrendered} JSON block(s) could not be drawn` };
    // Scripts on, as in the app (the kit runtime lays out flowcharts and wires tabs, sorting and charts).
    return { html: srcdocMod.buildSrcDoc(raw, { sanitizeOptions: { allowScripts: true, allowForms: true, allowSvg: true, allowInlineStyles: true, allowStyleTags: true } }), note: unrendered ? `${unrendered} JSON block(s) could not be drawn` : "" };
  }
  if (format === "openui-lang") {
    const css = readFileSync(join(BUNDLES, "render-openui.css"), "utf8");
    const js = readFileSync(join(BUNDLES, "render-openui.js"), "utf8");
    return { html: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div id="root"></div><script>${js}</script><script>window.renderOpenUI(${jsonLiteral(output)});</script></body></html>`, note: "" };
  }
  if (format === "jsonrender-shadcn") {
    const css = readFileSync(join(BUNDLES, "render-jr.css"), "utf8");
    const js = readFileSync(join(BUNDLES, "render-jr.js"), "utf8");
    const spec = core.compileSpecStream(output);
    return { html: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div id="root"></div><script>${js}</script><script>window.renderSpec(${jsonLiteral(spec)});</script></body></html>`, note: "shadcn Tailwind CSS built from class candidates (partial)" };
  }
  return { html: null, note: "no renderer" };
}

async function renderOne(browser, rec, file) {
  const { html, note } = pageFor(rec);
  const key = `${rec.format}|${rec.model}|${rec.promptId}`;
  const base = { key, format: rec.format, model: rec.model, promptId: rec.promptId, note };
  if (!html) return { ...base, rendered: null, reason: note };
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1, javaScriptEnabled: true, serviceWorkers: "block" });
  const page = await ctx.newPage();
  const pageErrors = [], consoleErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e.message).slice(0, 200)));
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text().slice(0, 200)); });
  await page.route("**/*", (r) => (/^https?:/.test(r.request().url()) ? r.abort() : r.continue()));
  let res = { ...base };
  try {
    await page.setContent(html, { waitUntil: "load", timeout: 20000 });
    await page.waitForTimeout(SETTLE_PAUSE_MS);
    await page.evaluate((cap) => Promise.race([
      Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming?.().endTime ?? Infinity)).map((a) => a.finished.catch(() => null))),
      new Promise((r) => setTimeout(r, cap)),
    ]), SETTLE_CAP_MS);
    await page.waitForTimeout(SETTLE_PAUSE_MS);
    const m = await page.evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden"; };
      const all = [...document.body.querySelectorAll("*")];
      const controls = "button,input,select,textarea,a[href],[role=button],[role=tab],[role=checkbox],[role=switch],[role=radio],[onclick]";
      return {
        visibleElements: all.filter(vis).length,
        interactiveControls: [...document.querySelectorAll(controls)].filter(vis).length,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        textChars: (document.body.innerText || "").trim().length,
      };
    });
    const shot = join(SHOTS, `${slug(rec.format)}__${slug(rec.model)}__${slug(rec.promptId)}.png`);
    await page.screenshot({ path: shot, fullPage: true });
    res = {
      ...base, rendered: pageErrors.length === 0 && (m.visibleElements > 0 || m.textChars > 0),
      pageErrors, consoleErrorCount: consoleErrors.length, consoleErrors: consoleErrors.slice(0, 5),
      visibleElements: m.visibleElements, interactiveControls: m.interactiveControls,
      overflow360: m.scrollWidth > m.clientWidth, scrollWidth: m.scrollWidth, clientWidth: m.clientWidth,
      screenshot: `results/screenshots/${slug(rec.format)}__${slug(rec.model)}__${slug(rec.promptId)}.png`,
    };
  } catch (e) {
    res = { ...base, rendered: false, reason: `harness error: ${String(e?.message ?? e).slice(0, 200)}`, pageErrors };
  } finally { await ctx.close(); }
  return res;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const files = readdirSync(RAW).filter((f) => f.endsWith(".json")).sort();
  const browser = await pw.chromium.launch({ channel: "chrome", headless: true });
  const rows = [];
  mkdirSync(SHOTS, { recursive: true });
  try {
    for (const f of files) {
      const rec = JSON.parse(readFileSync(join(RAW, f), "utf8"));
      if (!LIVE_FORMATS.includes(rec.format)) continue;
      if (!rec.output) { rows.push({ key: `${rec.format}|${rec.model}|${rec.promptId}`, rendered: null, reason: `no output (${rec.status})` }); continue; }
      rows.push(await renderOne(browser, rec, f));
    }
  } finally { await browser.close(); }
  mkdirSync(RESULTS, { recursive: true });
  writeFileSync(join(RESULTS, "render.json"), JSON.stringify({ generatedAt: new Date().toISOString(), viewport: VIEW, settle: { capMs: SETTLE_CAP_MS, pauseMs: SETTLE_PAUSE_MS }, rows }, null, 2) + "\n");
  console.log(`rendered ${rows.length} records; rendered ok: ${rows.filter((r) => r.rendered === true).length}`);
}
