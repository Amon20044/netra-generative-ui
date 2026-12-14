// Netra PartStream, render step. Draws every record of a run in headless Chrome the way its format is shown to a person, and
// checks it: did it draw, how much of the frame it fills, does it move.
//
//   netra    the scene HTML the pipeline streamed, framed by the package's own iframe document. The final scene is always drawn.
//            When the review changed the scene, the first scene the model wrote is drawn too (<id>__first.png).
//   threejs  the ```html block of the answer as the iframe's document.
// Both run in the same sandboxed iframe (allow-scripts only), 960x640, with the three.js CDN reachable. Two frames are taken one
// second apart: "moves" is a visible change between them. "coverage" is the share of pixels away from the background colour.
// Pixels are counted inside the browser, so the only dependency is playwright (a dev dependency of this repo).
//
// Usage: node render.mjs --dir runs/<run folder> [--pkg path/to/netra-engine] [--only id] [--gl swiftshader|gpu]
// Writes <run folder>/shots/*.png and <run folder>/render.json.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { HERE, arg, loadEngine, measure } from "./lib.mjs";

const DIR = resolve(String(arg("dir", "")));
if (!arg("dir") || !existsSync(DIR)) { console.error("--dir <run folder> is required (see runs/)"); process.exit(1); }
const ONLY = arg("only", null), GL = String(arg("gl", "swiftshader"));
const SHOTS = join(DIR, "shots");
const { chromium } = createRequire(join(HERE, "../../package.json"))("playwright");
const engine = await loadEngine();
const SANDBOX = { sanitizeOptions: { allowScripts: true, allowInlineStyles: true, allowStyleTags: true, allowSvg: true } };

export function threejsHtml(output) {
  const fence = String(output ?? "").match(/```html\s*\n([\s\S]*?)```/i) ?? String(output ?? "").match(/```\s*\n(<!doctype[\s\S]*?)```/i);
  return fence ? fence[1] : /^\s*(<!doctype|<html)/i.test(output ?? "") ? output : null;
}

/** In the page: share of pixels away from the most common colour, and the share that changed between two frames. */
const PIXELS = `(async ([a, b]) => {
  const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  const data = async (src) => { const i = await load(src), c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const g = c.getContext("2d"); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; };
  const A = await data(a), B = await data(b), n = A.length / 4, hist = new Map();
  for (let i = 0; i < A.length; i += 4 * 7) { const k = (A[i] >> 3) << 10 | (A[i + 1] >> 3) << 5 | (A[i + 2] >> 3); hist.set(k, (hist.get(k) ?? 0) + 1); }
  const bg = [...hist.entries()].sort((x, y) => y[1] - x[1])[0][0], br = (bg >> 10) << 3, bgG = ((bg >> 5) & 31) << 3, bb = (bg & 31) << 3;
  let off = 0, moved = 0;
  for (let i = 0; i < A.length; i += 4) {
    if (Math.abs(A[i] - br) + Math.abs(A[i + 1] - bgG) + Math.abs(A[i + 2] - bb) > 36) off++;
    if (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) > 30) moved++;
  }
  return { coverage: off / n, changed: moved / n };
})`;

async function draw(browser, job) {
  const page = await browser.newPage({ viewport: { width: 960, height: 640 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  try {
    await page.setContent('<!doctype html><body style="margin:0;background:#fff"><iframe sandbox="allow-scripts" style="border:0;width:960px;height:640px;display:block"></iframe></body>');
    await page.locator("iframe").evaluate((f, src) => { f.srcdoc = src; }, job.html);
    const frame = await (await page.$("iframe")).contentFrame();
    const t0 = Date.now();
    const ready = job.kind === "scene3d"
      ? await frame.waitForFunction(() => globalThis.NX3D?.scenes?.some((s) => s.ready || s.error) && (globalThis.NX3D.scenes.find((s) => s.ready) ? true : "error"), null, { timeout: 45_000 }).then((h) => h.jsonValue()).then((v) => v === true).catch(() => false)
      : await frame.waitForSelector("canvas", { timeout: 30_000 }).then(() => true).catch(() => false);
    const readyMs = Date.now() - t0;
    await page.waitForTimeout(2500);
    const a = await page.locator("iframe").screenshot();
    await page.waitForTimeout(1000);
    const b = await page.locator("iframe").screenshot();
    writeFileSync(join(SHOTS, `${job.name}.png`), a);
    const px = await page.evaluate(`${PIXELS}(${JSON.stringify([`data:image/png;base64,${a.toString("base64")}`, `data:image/png;base64,${b.toString("base64")}`])})`);
    return { ready, readyMs, coverage: +px.coverage.toFixed(4), blank: px.coverage < 0.01, moves: px.changed > 0.002, changed: +px.changed.toFixed(4), errors: errors.slice(0, 5) };
  } finally { await page.close(); }
}

// a record is <prompt id>.json with a promptId; render.json, grades and templates in the same folder are skipped
const files = readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();
mkdirSync(SHOTS, { recursive: true });
const glArgs = GL === "gpu" ? [] : ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--use-angle=swiftshader"];
const browser = await chromium.launch({ headless: true, args: glArgs });
const rows = [];
for (const f of files) {
  const rec = JSON.parse(readFileSync(join(DIR, f), "utf8")), id = rec.promptId;
  if (!id || rec.failed) continue;
  if (ONLY && id !== ONLY) continue;
  const jobs = [];
  if (rec.format === "threejs") jobs.push({ stage: "final", kind: "html", name: id, html: threejsHtml(rec.output) });
  else {
    const page = (s) => (s?.html ? engine.srcdoc.buildSrcDoc(s.html, SANDBOX) : null);
    jobs.push({ stage: "final", kind: "scene3d", name: id, html: page(rec.finalScene), spec: rec.finalScene?.spec });
    if (rec.firstScene?.html && rec.firstScene.html !== rec.finalScene?.html) jobs.push({ stage: "first", kind: "scene3d", name: `${id}__first`, html: page(rec.firstScene), spec: rec.firstScene.spec });
  }
  for (const job of jobs) {
    const row = { id, stage: job.stage, format: rec.format ?? "netra", shot: `shots/${job.name}.png` };
    if (job.kind === "scene3d") row.measured = measure(engine.root, job.spec);
    if (job.html) {
      // a screenshot that times out once (a busy software GPU) is tried again; a second failure is recorded, never fatal
      let drawn = null;
      for (let attempt = 0; attempt < 2 && !drawn; attempt++) drawn = await draw(browser, job).catch((e) => (attempt ? { ready: false, blank: true, moves: false, errors: [String(e).slice(0, 200)] } : null));
      Object.assign(row, drawn);
    } else Object.assign(row, { ready: false, blank: true, moves: false, note: job.kind === "html" ? "no HTML document in the answer" : "no scene" });
    row.drawn = !!job.html && row.ready && !row.blank;
    rows.push(row);
    console.log(`${`${id}${job.stage === "first" ? " (first)" : ""}`.padEnd(26)} ${row.drawn ? "drawn" : "NOT DRAWN"}  cover ${row.coverage ?? "-"}  moves ${row.moves}${row.measured?.problems != null ? `  problems ${row.measured.problems}` : ""}${row.errors?.length ? `  ${row.errors[0]}` : ""}`);
  }
}
await browser.close();
const out = join(DIR, "render.json");
const prev = ONLY && existsSync(out) ? JSON.parse(readFileSync(out, "utf8")).rows.filter((r) => r.id !== ONLY) : [];
writeFileSync(out, JSON.stringify({ engine: engine.rev, gl: GL, at: new Date().toISOString(), rows: [...prev, ...rows] }, null, 1));
console.log(`wrote ${out}`);
