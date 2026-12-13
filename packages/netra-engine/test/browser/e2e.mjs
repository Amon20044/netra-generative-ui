#!/usr/bin/env node
// Real-browser end-to-end suite (Chrome via Playwright). Not part of `npm test` (it needs a browser and the CDN);
// run it with `npm run test:browser`. It skips cleanly if Playwright or Chrome is unavailable.
import { localThree } from './localThree.mjs';
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
let chromium;
try { ({ chromium } = await import("playwright")); } catch {
  try { ({ chromium } = createRequire(join(here, "../../../../package.json"))("playwright")); } catch { console.log("SKIP: playwright not installed"); process.exit(0); }
}
const lib = await import("../../dist/index.js");
const { normalizeScene3D, build3dHead, TemplateRegistry, builtinSources, SCENE3D_ASSETS } = lib;
const { buildSrcDoc } = await import("../../dist/iframe/index.js");

let browser;
try { browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist"] }); } catch (e) { console.log("SKIP: Chrome unavailable:", e.message.split("\n")[0]); process.exit(0); }

// Chrome needs a real top-level origin to initialise a sandboxed srcdoc frame.
async function testPage(options) {
  const page = await browser.newPage(options);
  await localThree(page);
  await page.route("https://netra.test/", route => route.fulfill({contentType:"text/html",body:"<!doctype html>"}));
  await page.goto("https://netra.test/");
  return page;
}

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  <- " + detail}`); };
const esc = (s) => JSON.stringify(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const THEME = ":root{--primary:#8b5cf6;--accent:#ec4899;--nx-fg:#f4f4f8;--nx-muted:#a1a1b3;--nx-border:rgba(255,255,255,.14);--nx-surface:rgba(255,255,255,.05);--nx-s2:8px;--nx-s3:12px;--nx-s4:16px;--nx-radius:16px}body{margin:0;background:#0b0b12;color:#eee;font-family:system-ui;padding:8px}";

async function scenePage(specs, { vw = 760, extra = "" } = {}) {
  const page = await testPage({ viewport: { width: vw, height: 720 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  const html = `<!doctype html><html><head><meta charset=utf-8>${build3dHead()}<style>${THEME}</style></head><body>${specs.map((s) => `<div class="nx3d" data-nx3d="1" data-spec="${esc(s)}"></div>`).join("")}${extra}</body></html>`;
  await page.setContent(html, { waitUntil: "load" });
  await page.waitForFunction((n) => document.querySelectorAll("[data-nx3d-ready],[data-nx3d-failed]").length >= n, specs.length, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1200);
  return { page, errors };
}

// ---- 1. every asset renders cleanly, in one page each (isolation), with parts and no console errors
for (const id of Object.keys(SCENE3D_ASSETS)) {
  const spec = normalizeScene3D({ asset: id });
  const { page, errors } = await scenePage([spec]);
  const info = await page.evaluate(() => { const s = window.NX3D.scenes[0]; return { ready: s.ready, error: s.error, parts: s.nodes && Object.keys(s.nodes).length, canvas: !!document.querySelector("canvas"), w: document.querySelector("canvas")?.clientWidth, h: document.querySelector("canvas")?.clientHeight }; });
  check(`asset ${id} renders (${info.parts} parts)`, info.ready && info.parts > 0 && info.canvas && info.w > 100 && info.h > 100 && errors.length === 0, JSON.stringify({ ...info, errors: errors.slice(0, 2) }));
  await page.waitForTimeout(300);
  const framed = await page.evaluate(() => window.NX3D.scenes[0].framing());
  check(`asset ${id} is framed at the default view (>= 70% of parts fully in view)`, framed >= 0.7, `framing=${framed}`);
  // A presented WebGL canvas cannot be read back, so compare screenshots with and without it: any difference is drawn pixels.
  const box = await (await page.$("canvas")).boundingBox();
  const clip = { x: box.x, y: box.y, width: box.width, height: box.height };
  const withCanvas = await page.screenshot({ clip });
  await page.addStyleTag({ content: "canvas{visibility:hidden!important}" });
  const without = await page.screenshot({ clip });
  check(`asset ${id} draws visible pixels on a transparent canvas`, Buffer.compare(withCanvas, without) !== 0);
  await page.close();
}

// ---- 2. gestures: rotate, zoom (ctrl only), pan, reset; plain scrolling is never hijacked
{
  const { page } = await scenePage([normalizeScene3D({ asset: "rocket" })]);
  const cam = () => page.evaluate(() => { const s = window.NX3D.scenes[0]; return { p: s.camera.position.toArray(), d: s.camera.position.distanceTo(s.controls.target), t: s.controls.target.toArray() }; });
  const box = await (await page.$("canvas")).boundingBox();
  const c0 = await cam();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 30, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(300);
  const c1 = await cam();
  check("drag rotates the camera", Math.hypot(...c1.p.map((v, i) => v - c0.p[i])) > 0.3 && Math.abs(c1.d - c0.d) < 0.2, JSON.stringify([c0, c1]));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -400); await page.waitForTimeout(250);
  const c2 = await cam();
  check("plain wheel does NOT zoom (the page keeps scrolling)", Math.abs(c2.d - c1.d) < 0.05, `${c1.d} -> ${c2.d}`);
  await page.keyboard.down("Control"); await page.mouse.wheel(0, -400); await page.keyboard.up("Control"); await page.waitForTimeout(400);
  const c3 = await cam();
  check("ctrl + wheel zooms", c3.d < c2.d - 0.3, `${c2.d} -> ${c3.d}`);
  await page.keyboard.down("Shift"); await page.mouse.move(box.x + 200, box.y + 200); await page.mouse.down(); await page.mouse.move(box.x + 260, box.y + 230, { steps: 6 }); await page.mouse.up(); await page.keyboard.up("Shift"); await page.waitForTimeout(300);
  const c4 = await cam();
  check("shift + drag pans the target", Math.hypot(...c4.t.map((v, i) => v - c3.t[i])) > 0.05, JSON.stringify([c3.t, c4.t]));
  await page.dblclick("canvas"); await page.waitForTimeout(1000);
  const c5 = await cam();
  check("double-click resets the view", Math.abs(c5.d - c0.d) < 0.6 && Math.hypot(...c5.t) < 0.3, JSON.stringify([c0.d, c5.d, c5.t]));
  check("canvas allows vertical page scroll on touch", await page.evaluate(() => getComputedStyle(document.querySelector("canvas")).touchAction === "pan-y"));
  await page.hover(".nx3d-stage"); await page.waitForTimeout(250); await page.click(".nx3d-vbtn:has-text('Interact')");
  check("Interact enables full touch gestures", await page.evaluate(() => getComputedStyle(document.querySelector("canvas")).touchAction === "none"));
  await page.close();
}

// ---- 3. explode, callouts, sliders, narrated story
{
  const { page, errors } = await scenePage([normalizeScene3D({ asset: "falcon-9" })]);
  const spread = () => page.evaluate(() => { const s = window.NX3D.scenes[0]; const b = new (s.camera.constructor.prototype.constructor === Object ? Object : Object)(); return Object.values(s.nodes).map((n) => n.position.length()).reduce((a, v) => a + v, 0); });
  const before = await spread();
  await page.hover(".nx3d-stage"); await page.waitForTimeout(250); await page.click(".nx3d-vbtn:has-text('Explode')"); await page.waitForTimeout(1200);
  const after = await spread();
  check("Explode moves the parts apart", after > before + 1, `${before} -> ${after}`);
  check("labels render inside the stage and never clip", await page.evaluate(() => { const st = document.querySelector(".nx3d-stage").getBoundingClientRect(); return [...document.querySelectorAll(".nx3d-label")].filter((l) => l.style.visibility === "visible").every((l) => { const r = l.getBoundingClientRect(); return r.left >= st.left - 1 && r.right <= st.right + 1 && r.top >= st.top - 1 && r.bottom <= st.bottom + 1; }); }));
  check("no console errors in the explode flow", errors.length === 0, errors.join("|"));
  await page.close();
}
{
  const { page } = await scenePage([normalizeScene3D({ asset: "brain" })], { vw: 520 });
  const info = await page.evaluate(() => ({ lines: document.querySelectorAll(".nx3d-leader").length, labels: [...document.querySelectorAll(".nx3d-label")].filter((l) => l.style.visibility === "visible").length, overlap: (() => { const ls = [...document.querySelectorAll(".nx3d-label")].filter((l) => l.style.visibility === "visible").map((l) => l.getBoundingClientRect()); for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) { const a = ls[i], b = ls[j]; if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) return true; } return false; })() }));
  check("callout labels get a leader line each and never overlap (narrow viewport)", info.lines >= info.labels && info.labels >= 5 && !info.overlap, JSON.stringify(info));
  await page.close();
}
{
  const { page, errors } = await scenePage([normalizeScene3D({ asset: "projectile" })]);
  const hud0 = await page.evaluate(() => document.querySelector(".nx3d-hint").textContent);
  await page.evaluate(() => { const i = document.querySelector(".nx3d-var input"); i.value = "70"; i.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.waitForTimeout(400);
  const hud1 = await page.evaluate(() => document.querySelector(".nx3d-hint").textContent);
  check("a slider changes the physics and the live readout", hud0 !== hud1 && /Range/.test(hud1), `${hud0} -> ${hud1}`);
  check("projectile: no console errors while animating", errors.length === 0, errors.join("|"));
  await page.close();
}
{
  const spec = normalizeScene3D({ asset: "rocket", steps: [{ title: "Engine", text: "The engine pushes hot gas down.", focus: ["engine", "exhaust"] }, { title: "Fins", text: "Fins keep it straight.", focus: ["fins"], explode: 0.6 }] });
  const reg = new TemplateRegistry(builtinSources());
  const doc = buildSrcDoc(reg.render("scene3d", spec), { sanitizeOptions: { allowScripts: true, allowForms: true, allowInlineStyles: true, allowStyleTags: true }, camouflage: true });
  const page = await testPage({ viewport: { width: 700, height: 800 } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent(`<body style="margin:0;background:#0b0b12"><iframe id=f sandbox="allow-scripts" style="width:660px;height:760px;border:0"></iframe></body>`);
  await page.evaluate((d) => { document.getElementById("f").srcdoc = d; }, doc);
  const frame = await (await page.waitForSelector("#f")).contentFrame();
  await frame.waitForSelector("[data-nx3d-ready]", { timeout: 60000 });
  check("3D scene works inside the sandboxed iframe (allow-scripts only)", await frame.evaluate(() => window.NX3D.scenes[0].ready === true));
  await frame.click(".nx-story-play"); await page.waitForTimeout(2500);
  const st = await frame.evaluate(() => ({ playing: document.querySelector(".nx-story").hasAttribute("data-playing"), words: document.querySelectorAll(".nx-w-on").length }));
  check("narration plays: word-by-word highlight under a top-right play button", st.playing && st.words > 2, JSON.stringify(st));
  const btn = await (await frame.$(".nx-story-play")).boundingBox(), stage = await (await frame.$(".nx3d-stage")).boundingBox(), cap = await (await frame.$(".nx-story-cap")).boundingBox();
  check("playback has its own row above the 3D viewport", btn.x > stage.x + stage.width * 0.8 && btn.y + btn.height <= stage.y, JSON.stringify({ btn, stage }));
  check("the caption leaves the full model viewport clear", cap.y >= stage.y + stage.height + 6, JSON.stringify({ cap, stage }));
  // the timeline is a scrubber: dragging to 70% of it jumps into the third step of three
  const segs = await (await frame.$(".nx-story-segs")).boundingBox();
  await frame.evaluate(() => { const s = window.NX3D.scenes[0].story; s && s.pause(); });
  await page.mouse.move(segs.x + segs.width * 0.1, segs.y + segs.height / 2); await page.mouse.down(); await page.mouse.move(segs.x + segs.width * 0.72, segs.y + segs.height / 2, { steps: 6 }); await page.mouse.up();
  const scrub = await frame.evaluate(() => ({ step: +document.querySelector(".nx-story-cap").getAttribute("data-step"), now: +document.querySelector(".nx-story-segs").getAttribute("aria-valuenow"), n: document.querySelectorAll(".nx-seg").length }));
  const want = 0.72 * scrub.n;
  check("the timeline scrubs like a media slider (drag to a point in the story)", scrub.step === Math.floor(want) && Math.abs(scrub.now - want) < 0.08, JSON.stringify(scrub));
  await frame.evaluate(() => { const s = window.NX3D.scenes[0].story; s && s.goto(0); s && s.play(); });
  await page.waitForTimeout(3500);
  check("the story advances to the next step", await frame.evaluate(() => document.querySelector(".nx-story-cap").getAttribute("data-step") !== "0"));
  await page.locator("#f").evaluate(el => el.style.width = "340px");
  await frame.evaluate(() => {
    window.NX3D.scenes[0].story.pause();
    document.querySelector(".nx-cap-text").textContent = "This longer explanation should wrap cleanly without clipping the model. ".repeat(4);
  });
  await page.waitForTimeout(250);
  check("mobile captions grow between the model and wrapped controls", await frame.evaluate(() => {
    const rect = sel => document.querySelector(sel).getBoundingClientRect();
    const cap = rect(".nx3d-cap"), model = rect(".nx3d-stage canvas"), tools = rect(".nx3d-viewbar");
    return cap.height > 140 && cap.top >= model.bottom + 6 && tools.top >= cap.bottom && rect(".nx3d-story-head").bottom <= model.top &&
      rect(".nx-story-stage").bottom >= tools.bottom - 1 && document.querySelector(".nx3d-cap").scrollHeight <= cap.height + 1;
  }));
  check("no page errors in the story flow", errors.length === 0, errors.join("|"));
  await page.close();
}

// ---- 4. formulas (KaTeX), layout guard, charts
{
  const reg = new TemplateRegistry(builtinSources());
  const html = reg.render("formula", { latex: "e^{i\\pi}+1=0", title: "Euler", caption: "The most beautiful equation.", notes: [{ symbol: "i", meaning: "imaginary unit" }] }) + reg.render("derivation", { steps: [{ latex: "ax^2+bx+c=0", note: "Start" }, { latex: "x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}", note: "Result" }] });
  const doc = buildSrcDoc(html, { sanitizeOptions: { allowScripts: true, allowInlineStyles: true, allowStyleTags: true }, camouflage: true });
  const page = await testPage({ viewport: { width: 640, height: 700 } });
  await page.setContent(`<body style="margin:0;background:#0b0b12"><iframe id=f sandbox="allow-scripts" style="width:600px;height:640px;border:0"></iframe></body>`);
  await page.evaluate((d) => { document.getElementById("f").srcdoc = d; }, doc);
  const frame = await (await page.waitForSelector("#f")).contentFrame();
  await frame.waitForSelector(".katex", { timeout: 30000 }).catch(() => {});
  const n = await frame.evaluate(() => ({ katex: document.querySelectorAll(".katex").length, pending: document.querySelectorAll("[data-nx-math]:not([data-nx-done])").length }));
  check("KaTeX typesets every formula", n.katex >= 4 && n.pending === 0, JSON.stringify(n));
  await page.close();
}
{
  const hostile = `<div style="position:fixed;top:0;left:0;width:100vw;height:100vh;background:rgba(255,0,0,.3)">overlay</div><div style="width:900px;height:40px;background:#334">wide</div><table style="width:1100px"><tr><td>a</td><td>b</td></tr></table><div class="nx-circle" style="--nx-circle:120px;background:#223"><div>Extraordinarily long circle label</div></div><div style="height:30px;overflow:hidden;padding:10px;background:#223">line one<br>line two<br>line three</div>`;
  const doc = buildSrcDoc(hostile, { sanitizeOptions: { allowScripts: true, allowInlineStyles: true, allowStyleTags: true }, camouflage: true });
  const page = await testPage({ viewport: { width: 420, height: 700 } });
  await page.setContent(`<iframe id=f sandbox="allow-scripts" style="width:380px;height:600px;border:0"></iframe>`);
  await page.evaluate((d) => { document.getElementById("f").srcdoc = d; }, doc);
  const frame = await (await page.waitForSelector("#f")).contentFrame();
  await page.waitForTimeout(1200);
  const r = await frame.evaluate(() => ({ overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, fixed: [...document.querySelectorAll("*")].some((e) => getComputedStyle(e).position === "fixed"), grew: (() => { const c = [...document.querySelectorAll("div")].find((d) => d.textContent.startsWith("line one")); return c.clientHeight >= c.scrollHeight - 1; })() }));
  check("layout guard: no horizontal overflow, no fixed overlay, clipped box grew", !r.overflowX && !r.fixed && r.grew, JSON.stringify(r));
  await page.close();
}
{
  const html = `<div class="nx-card"><div id="l"></div></div><div class="nx-card"><div id="d"></div></div><div class="nx-card"><div id="r"></div></div><script>NX.line("#l",{values:[1,4,2,8,5,9]});NX.donut("#d",{items:[{label:"A",value:3},{label:"B",value:1}]});NX.race("#r",{frames:[{label:"1",items:[{name:"x",value:2},{name:"y",value:5}]},{label:"2",items:[{name:"x",value:6},{name:"y",value:5}]}]});</script>`;
  const doc = buildSrcDoc(html, { sanitizeOptions: { allowScripts: true, allowInlineStyles: true, allowStyleTags: true }, camouflage: true });
  const page = await testPage({ viewport: { width: 640, height: 900 } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent(`<iframe id=f sandbox="allow-scripts" style="width:600px;height:860px;border:0"></iframe>`);
  await page.evaluate((d) => { document.getElementById("f").srcdoc = d; }, doc);
  const frame = await (await page.waitForSelector("#f")).contentFrame();
  await page.waitForTimeout(2500);
  const c = await frame.evaluate(() => ({ line: !!document.querySelector(".nx-line svg path"), donut: document.querySelectorAll(".nx-slice").length, race: document.querySelectorAll(".nx-race-row").length }));
  check("NX data primitives render (line, donut, race)", c.line && c.donut === 2 && c.race === 2 && errors.length === 0, JSON.stringify([c, errors]));
  await page.close();
}

// ---- 5. quiz: right/wrong feedback, rubric-scored open answer, final score, retry
{
  const reg = new TemplateRegistry(builtinSources());
  const html = reg.render("quiz", { title: "Check", questions: [
    { type: "mcq", q: "Pick B", options: ["A", "B", "C"], answer: 1, explain: "B is right." },
    { type: "short", q: "Energy currency?", accept: ["ATP"] },
    { type: "open", q: "Why folds?", keyPoints: ["surface area", "ATP"], points: 2 },
  ] });
  const doc = buildSrcDoc(html, { sanitizeOptions: { allowScripts: true, allowForms: true, allowInlineStyles: true, allowStyleTags: true }, camouflage: true });
  const page = await testPage({ viewport: { width: 640, height: 760 } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent(`<body style="margin:0;background:#0b0b12"><iframe id=f sandbox="allow-scripts" style="width:600px;height:720px;border:0"></iframe></body>`);
  await page.evaluate((d) => { document.getElementById("f").srcdoc = d; }, doc);
  const f = await (await page.waitForSelector("#f")).contentFrame();
  await f.waitForSelector(".nxq-opt");
  await f.click(".nxq-opt:nth-child(1)");
  check("quiz: a wrong answer is marked wrong and the right one revealed", await f.evaluate(() => document.querySelectorAll(".nxq-opt.wrong").length === 1 && document.querySelectorAll(".nxq-opt.right").length === 1));
  await f.click("text=Next question");
  await f.fill(".nxq-field", "atp"); await f.press(".nxq-field", "Enter");
  check("quiz: a short answer is graded case-insensitively", await f.evaluate(() => /Correct/.test(document.querySelector(".nxq-fb").textContent)));
  await f.click("text=Next question");
  await f.fill(".nxq-field", "The folds add surface area, so more ATP can be made.");
  await f.click("text=Check answer");
  check("quiz: a subjective answer is scored by rubric", await f.evaluate(() => /100%/.test(document.querySelector(".nxq-fb").textContent)));
  await f.click("text=See my score"); await page.waitForTimeout(1100);
  const fin = await f.evaluate(() => ({ pct: document.querySelector(".nxq-pct").textContent, rows: document.querySelectorAll(".nxq-review li").length }));
  check("quiz: final score and a review row per question", fin.pct === "75%" && fin.rows === 3, JSON.stringify(fin));
  await f.click("text=Try again");
  check("quiz: retry restarts at question 1", await f.evaluate(() => /Question 1 of 3/.test(document.querySelector(".nxq-meta").textContent)) && errors.length === 0, errors.join("|"));
  await page.close();
}

// ---- 8. modelling: SDF solids, booleans, hollows, blobs, modifiers; speed control; the self-check probe
{
  const spec = normalizeScene3D({ parts: [
    { id: "block", type: "box", size: [2, 1.2, 1.2], bevel: 0.2, color: "#d97757" }, { id: "h1", type: "cylinder", size: [0.28, 0.28, 3], rot: [90, 0, 0], pos: [-0.6, 0, 0] }, { id: "h2", type: "cylinder", size: [0.28, 0.28, 3], pos: [0.6, 0, 0] },
    { id: "bowl", type: "sphere", size: [0.7], pos: [0, 1.6, 0], modifiers: [{ mod: "shell", t: 0.08 }] }, { id: "cut", type: "box", size: [3, 1, 3], pos: [0, 2.2, 0] },
    { id: "b1", type: "sphere", size: [0.4], pos: [2.2, 0, 0], color: "#788c5d" }, { id: "b2", type: "sphere", size: [0.3], pos: [2.7, 0.4, 0] },
    { id: "tw", type: "box", size: [0.5, 1.6, 0.5], pos: [-2.2, 0, 0], modifiers: [{ mod: "twist", k: 2 }, { mod: "taper", from: 1, to: 0.3, h: 1.6 }] }],
    ops: [{ op: "subtract", of: "block", with: ["h1", "h2"] }, { op: "subtract", of: "bowl", with: ["cut"] }, { op: "smooth-union", of: "b1", with: ["b2"], k: 0.3 }] });
  const { page, errors } = await scenePage([spec]);
  const info = await page.evaluate(() => { const s = window.NX3D.scenes[0]; const outlines = []; s.root.traverse((o) => o.userData.isOutline && outlines.push(o)); return { ready: s.ready, err: s.error, parts: Object.keys(s.nodes).length, outlines: outlines.length, framing: s.framing() }; });
  check("modelling: boolean, hollow, blob and twist solids mesh and render in the browser", info.ready && info.parts === 4 && info.framing >= 0.8 && errors.length === 0, JSON.stringify({ info, errors: errors.slice(0, 2) }));
  check("toon look: every opaque surface gets a dark outline", info.outlines >= 4, JSON.stringify(info));
  await page.close();
}
{
  const html = `<style>@keyframes go{to{transform:translateX(100px)}}</style><div id=bar style="width:40px;height:16px;background:#d97757;animation:go 2s linear infinite"></div><button id=a>Ok</button><button id=dead>Does nothing</button><div id=o>0</div><script>a.addEventListener('click',()=>{o.textContent='1'});</script>`;
  const page = await testPage({ viewport: { width: 900, height: 700 } });
  const doc = buildSrcDoc(html, { sanitizeOptions: { allowScripts: true, allowForms: true, allowInlineStyles: true, allowStyleTags: true, allowSvg: true } });
  await page.setContent(`<iframe id=f style="width:800px;height:400px" sandbox="allow-scripts" srcdoc="${doc.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"></iframe>`);
  const f = page.frames().find((x) => x !== page.mainFrame());
  await page.waitForTimeout(500);
  const real = () => f.evaluate(() => new Promise((r) => { const t = performance.now(); setTimeout(() => r(performance.now() - t), 1000); }));
  const t1 = await real();
  await page.evaluate(() => document.getElementById("f").contentWindow.postMessage({ nxMotion: { speed: 0.25 } }, "*"));
  await page.waitForTimeout(200);
  const t2 = await real();
  check("motion speed: the frame's clock and CSS animations follow the slider", t2 < t1 * 0.4 && (await f.evaluate(() => document.getAnimations()[0]?.playbackRate)) === 0.25, `${t1} vs ${t2}`);
  await page.evaluate(() => document.getElementById("f").contentWindow.postMessage({ nxMotion: { speed: 1, reduce: true } }, "*"));
  await page.waitForTimeout(200);
  check("reduce motion: decorative animation collapses", await f.evaluate(() => document.documentElement.classList.contains("nx-reduce") && getComputedStyle(document.getElementById("bar")).animationIterationCount === "1"));
  await page.evaluate(() => document.getElementById("f").contentWindow.postMessage({ nxMotion: { speed: 1, reduce: false } }, "*"));
  const rep = await page.evaluate(() => new Promise((res) => { window.addEventListener("message", (e) => e.data && e.data.nxReport && res(e.data.nxReport)); document.getElementById("f").contentWindow.postMessage({ nxProbe: { id: "x", clicks: true, bg: "rgb(33,33,33)" } }, "*"); }));
  check("self-check probe: finds the control that does nothing, and not the one that works", rep.issues.some((i) => i.rule === "dead-control" && /Does nothing/.test(i.message) && !/Ok\b/.test(i.message)) && rep.metrics.controls === 2, JSON.stringify(rep));
  await page.close();
}
// ---- 8a. the 2D design inspector: finds what a designer sees, in every state; passes a well-made visual; draws a picture from inside the sandbox
{
  const { readFileSync } = await import("node:fs");
  const inspect = async (html, width, exercise = true) => {
    const page = await testPage({ viewport: { width: 900, height: 900 } });
    const doc = buildSrcDoc(html, { camouflage: true, inspect: true, sanitizeOptions: { allowScripts: true, allowForms: true, allowInlineStyles: true, allowStyleTags: true, allowSvg: true } });
    await page.setContent(`<body style="margin:0;background:#212121"><iframe id=f sandbox="allow-scripts" style="width:${width}px;height:800px;border:0"></iframe></body>`);
    await page.evaluate((d) => new Promise((r) => { const f = document.getElementById("f"); f.onload = r; f.srcdoc = d; }), doc);
    const rep = await page.evaluate((ex) => new Promise((res) => { addEventListener("message", (e) => e.data?.nxInspection && res(e.data.nxInspection)); document.getElementById("f").contentWindow.postMessage({ nxInspect: { id: "x", bg: "rgb(33,33,33)", exercise: ex, shots: true } }, "*"); }), exercise);
    const px = rep.shots[0] ? await page.evaluate((src) => new Promise((res) => { const i = new Image(); i.onload = () => { const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const g = c.getContext("2d"); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data, s = new Set(); for (let k = 0; k < d.length; k += 404) s.add(`${d[k] >> 4},${d[k + 1] >> 4},${d[k + 2] >> 4}`); res({ w: i.width, h: i.height, colours: s.size }); }; i.src = src; }), rep.shots[0].src) : null;
    await page.close();
    return { ...rep, px, rules: rep.issues.map((i) => i.rule) };
  };
  const fx = (n) => readFileSync(join(here, "../fixtures/ui", n), "utf8");
  const bad = await inspect(fx("flight-tracker.html"), 557);
  for (const r of ["stretched-pill", "debug-dump", "misaligned-fields", "cramped", "content-edge", "tiny-text", "empty-start"]) check(`inspector catches ${r}`, bad.rules.includes(r), bad.rules.join());
  check("inspector: a picture of the frame with real content, in the opening and the used state", bad.shots.length === 2 && bad.px.w > 500 && bad.px.colours > 8, JSON.stringify(bad.px));
  for (const w of [557, 360]) { const good = await inspect(fx("flight-good.html"), w); check(`inspector passes a well-made tracker at ${w}px after ${good.states} states`, good.issues.length === 0 && good.states > 5, JSON.stringify(good.issues)); }
  // balance and rhythm: the compound-interest calculator a model produced, with every defect a reader noticed
  const cbad = await inspect(fx("compound-bad.html"), 720);
  for (const r of ["unit-wrap", "label-gap", "uneven-controls", "legend-mismatch", "odd-ticks", "split-figure"]) check(`inspector catches ${r}`, cbad.rules.includes(r), cbad.rules.join());
  for (const w of [720, 540, 360]) { const good = await inspect(fx("compound-good.html"), w); check(`inspector passes a balanced calculator built from the kit tokens at ${w}px`, good.issues.length === 0, JSON.stringify(good.issues)); }
  const nan = await inspect('<div class="nx-card"><label class="nx-field"><span class="nx-label">Amount <span class="nx-value">1</span></span><input type="number" id="n" value="4"></label><p id="o">2</p></div><script>n.oninput=()=>{o.textContent=12/parseFloat(n.value)}</script>', 557);
  check("inspector: a state only one control away that shows NaN or Infinity is an error, with the state named", nan.issues.some((i) => i.rule === "bad-value" && i.severity === "error" && /after entering/.test(i.message)), JSON.stringify(nan.issues));
  const over = await inspect('<div class="nx-card" style="position:relative;height:120px"><p style="position:absolute;top:20px;left:20px;margin:0">Arrival at gate</p><p style="position:absolute;top:24px;left:40px;margin:0">Departure hall</p></div>', 557);
  check("inspector: text on top of text is an error", over.issues.some((i) => i.rule === "overlap" && i.severity === "error"), JSON.stringify(over.issues));
  const wide = await inspect('<div class="nx-card"><div style="display:flex;gap:16px"><span style="flex:none;width:300px">Departure board</span><span style="flex:none;width:300px">Arrival board</span></div></div>', 360, false);
  check("inspector: overflow on a phone is caught", wide.rules.includes("horizontal-overflow"), wide.rules.join());
  const late = await inspect('<div class="nx-card nx-rise-in" style="--d:3s"><h3 class="nx-h3">Late entrance</h3><p>Text that fades in slowly</p></div>', 557, false);
  check("inspector: entrance animations are settled before judging (the picture is not blank)", late.px.colours > 4, JSON.stringify(late.px));
}
// ---- 8a2. diagrams: NX.graph lays out system designs and ER diagrams from markup; nothing overlaps or leaves the frame, at any width
{
  const { readFileSync } = await import("node:fs");
  const fx = (n) => readFileSync(join(here, "../fixtures/ui", n), "utf8");
  const geom = async (html, width) => {
    const page = await testPage({ viewport: { width: 900, height: 1200 } });
    const doc = buildSrcDoc(html, { camouflage: true, sanitizeOptions: { allowScripts: true, allowInlineStyles: true, allowStyleTags: true, allowSvg: true } });
    await page.setContent(`<body style="margin:0;background:#212121"><iframe id=f sandbox="allow-scripts allow-same-origin" style="width:${width}px;height:1100px;border:0"></iframe></body>`);
    await page.evaluate((d) => new Promise((r) => { const f = document.getElementById("f"); f.onload = r; f.srcdoc = d; }), doc);
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => { const d = document.getElementById("f").contentDocument, g = d.querySelector(".nx-graph"), gr = g.getBoundingClientRect(), W = d.documentElement.clientWidth;
      const ns = [...g.querySelectorAll("[data-id]")].map((n) => { const b = n.getBoundingClientRect(); return { id: n.dataset.id, x: b.left, y: b.top, r: b.right, b: b.bottom, icon: !!n.querySelector("svg") }; });
      let overlaps = 0; for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) { const a = ns[i], c = ns[j]; if (a.x < c.r - 1 && c.x < a.r - 1 && a.y < c.b - 1 && c.y < a.b - 1) overlaps++; }
      const groups = [...g.querySelectorAll(".nx-ggroup")].map((x) => x.getBoundingClientRect());
      return { ready: g.classList.contains("nx-graph-ready"), n: ns.length, edges: g.querySelectorAll(".nx-gedge").length, overlaps, outside: ns.filter((n) => n.x < gr.left - 1 || n.r > Math.max(gr.right, W) + 1).length, scrollW: d.documentElement.scrollWidth - W, icons: ns.every((n) => n.icon) || !ns.some((n) => n.icon), pos: Object.fromEntries(ns.map((n) => [n.id, n])), groups: groups.length, inGroup: groups.length ? ["research", "exec", "memory"].every((id) => { const n = ns.find((x) => x.id === id); return groups.some((G) => n.x >= G.left && n.r <= G.right && n.y >= G.top && n.b <= G.bottom); }) : true };
    });
    await page.close();
    return r;
  };
  for (const w of [720, 540, 360]) {
    const s = await geom(fx("system-graph.html"), w);
    check(`diagram at ${w}px: 9 nodes laid out, 10 edges, no overlaps, nothing outside the frame`, s.ready && s.n === 9 && s.edges === 10 && s.overlaps === 0 && s.outside === 0 && s.scrollW <= 1, JSON.stringify({ ...s, pos: undefined }));
    check(`diagram at ${w}px: dependencies flow downwards (each node below what it depends on) and the swarm group encloses its members`, s.pos.gw.y > s.pos.ux.b && s.pos.mgr.y > s.pos.gw.b && s.pos.research.y > s.pos.mgr.b && s.pos.tools.y > s.pos.exec.b && s.pos.pg.y > s.pos.tools.b && s.groups === 1 && s.inGroup, JSON.stringify(s.pos));
    const e = await geom(fx("er-graph.html"), w);
    check(`ER diagram at ${w}px: 4 tables, 3 relations, no overlaps, fits, and flows from users to orders (left to right when there is room, top-down when narrow)`, e.ready && e.n === 4 && e.edges === 3 && e.overlaps === 0 && e.outside === 0 && e.scrollW <= 1 && (e.pos.orders.y > e.pos.users.b || e.pos.orders.x > e.pos.users.r), JSON.stringify({ ...e, pos: undefined }));
  }
}
// ---- 8b. hierarchical Explode: roots fly out spherically, children fan out from THEIR parent, layer by layer
{
  const spec = normalizeScene3D({ parts: [
    { id: "hub", type: "sphere", size: [0.4] }, { id: "arm", parent: "hub", type: "capsule", size: [0.08, 0.9], pos: [0.7, 0, 0], rot: [0, 0, 90] }, { id: "tip", parent: "arm", type: "cone", size: [0.12, 0.3], pos: [0, 0.55, 0] }],
    ops: [{ op: "radial", of: "arm", count: 6, axis: "y" }] });
  const { page, errors } = await scenePage([spec]);
  const r = await page.evaluate(() => { const s = window.NX3D.scenes[0]; s.setExplode(1); const mv = (id) => s.nodes[id].position.length(); const dir = (id) => s.nodes[id].position.clone().normalize(); const arms = Object.keys(s.nodes).filter((k) => /^arm/.test(k)), tips = Object.keys(s.nodes).filter((k) => /^tip/.test(k)); return { hub: mv("hub"), arm: arms.map(mv), tip: tips.map((k) => s.nodes[k].position.distanceTo(s.nodes[s.nodes[k].userData.parent].position)), armDirs: arms.map((k) => dir(k).toArray()), levels: [s.nodes.hub.userData.level, s.nodes[arms[0]].userData.level, s.nodes[tips[0]].userData.level] }; });
  const distinct = new Set(r.armDirs.map((d) => d.map((v) => v.toFixed(1)).join(","))).size;
  check("hierarchical explode: the hub (root at the centre) stays, six arms fly out in six different directions, each tip fans out from its own arm (layer by layer)", r.hub < 0.01 && r.arm.every((v) => v > 0.3) && distinct === 6 && r.tip.every((v) => v > 0.15) && r.levels.join() === "0,1,2" && errors.length === 0, JSON.stringify(r));
  await page.close();
}
// ---- 8c. polygon-mesh edits render: loop cut + edge bevel + creased subdivision + extrude on a box, a rim-beveled cylinder
{
  const spec = normalizeScene3D({ parts: [
    { id: "blade", type: "box", size: [1.6, 0.3, 0.7], pos: [-1.1, 0, 0], color: "#d97757", edit: [{ op: "loopcut", axis: "x", count: 2 }, { op: "bevel", edges: { between: ["top", "front"] }, width: 0.05, segments: 3 }, { op: "extrude", faces: { tag: "top" }, distance: 0.2, scale: 0.4 }] },
    { id: "pad", type: "box", size: [0.9, 0.9, 0.9], pos: [0.6, 0, 0], color: "#6a9bcc", edit: [{ op: "subdivide", levels: 2, crease: { between: ["top", "front"] }, sharpness: 3 }] },
    { id: "can", type: "cylinder", size: [0.4, 0.4, 0.9], pos: [1.9, 0, 0], color: "#788c5d", edit: [{ op: "bevel", edges: { between: ["top", "side"] }, width: 0.06, segments: 2 }] }] });
  const { page, errors } = await scenePage([spec]);
  const info = await page.evaluate(() => { const s = window.NX3D.scenes[0]; return { ready: s.ready, err: s.error, framing: s.framing(), tris: Object.values(s.nodes).map((n) => n.userData.mesh.geometry.attributes.position.count / 3) }; });
  check("mesh edits (loop cut, bevel, creased subdivision, extrude) build and render in the browser", info.ready && info.framing >= 0.8 && info.tris.every((t) => t > 12) && errors.length === 0, JSON.stringify({ info, errors: errors.slice(0, 2) }));
  await page.close();
}
// ---- 8d. the 3D self-check: screenshots from four sides, coverage and crop detection, failure detection
{
  const probeScene = async (html) => {
    const page = await testPage({ viewport: { width: 900, height: 700 } });
    const doc = buildSrcDoc(html, { sanitizeOptions: { allowScripts: true, allowForms: true, allowInlineStyles: true, allowStyleTags: true }, camouflage: true });
    await page.setContent(`<iframe id=f style="width:720px;height:520px;border:0" sandbox="allow-scripts" srcdoc="${doc.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"></iframe>`);
    const rep = await page.evaluate(() => new Promise((res) => { window.addEventListener("message", (e) => e.data && e.data.nxReport && res(e.data.nxReport)); const f = document.getElementById("f"); const go = () => f.contentWindow.postMessage({ nxProbe: { id: "x", clicks: false, thumbs: true, interact3d: true, bg: "rgb(33,33,33)", settle: 400, wait3d: 25000 } }, "*"); f.addEventListener("load", go); setTimeout(go, 1500); }));
    await page.close();
    return rep;
  };
  const reg = new TemplateRegistry(builtinSources());
  const good = await probeScene(reg.render("scene3d", normalizeScene3D({ asset: "car", steps: [{ text: "Body", focus: ["body"] }, { text: "Wheels", focus: ["wheels"] }] })));
  check("3D tester: a healthy scene passes from six angles and its interactions (explode, motion, story) work", good.issues.length === 0 && good.metrics.views.length === 6 && good.metrics.views.every((v) => v.coverage > 0.01) && good.thumbs.length === 7 && good.thumbs[0].startsWith("data:image/jpeg") && good.thumbs.slice(1).every((t) => t.startsWith("data:image/png")), JSON.stringify({ issues: good.issues, views: good.metrics.views }));
  const flat = await probeScene(reg.render("scene3d", normalizeScene3D({ parts: [{ id: "sheet", type: "box", size: [2, 2, 0.002], pos: [0, 1, 0] }] })));
  check("3D tester: a paper-thin model is caught (it vanishes when seen edge-on)", flat.issues.some((i) => i.rule === "3d-paper-thin"), JSON.stringify(flat.issues));
  const bad = await probeScene('<div class="nx3d" data-nx3d="1" data-spec="{not json"></div>');
  check("3D self-check: a scene that fails to start is reported as an error", bad.issues.some((i) => i.rule === "3d-failed" && i.severity === "error"), JSON.stringify(bad.issues));
}
// ---- 8e. live 3D: an empty stage fills in as steps stream; the final scene crossfades in; an edit overlays a finished scene
{
  const reg = new TemplateRegistry(builtinSources());
  const doc = buildSrcDoc(reg.render("scene3d", normalizeScene3D({ live: true })), { camouflage: true, sanitizeOptions: { allowScripts: true, allowForms: true, allowInlineStyles: true, allowStyleTags: true } });
  const page = await testPage({ viewport: { width: 900, height: 640 } });
  const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.setContent(`<body style="margin:0;background:#212121"><iframe id=f style="width:880px;height:560px;border:0" sandbox="allow-scripts" srcdoc="${doc.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"></iframe></body>`);
  const fr = () => page.frames().find((x) => x !== page.mainFrame());
  const hist = []; const push = async (ops, ms) => { hist.push(...ops); await page.evaluate((o) => document.getElementById("f").contentWindow.postMessage({ nxScene: { ops: o } }, "*"), hist); await page.waitForTimeout(ms); };
  const P = (id, type, size, pos, extra = {}) => ({ id, type, size, pos, ...extra });
  await page.waitForTimeout(2500);
  const empty = await fr().evaluate(() => ({ live: !!document.querySelector(".nx3d").__nx3dLive, canvas: !!document.querySelector("canvas"), rows: document.querySelectorAll(".nx3d-layer").length }));
  check("live 3D: it starts as an empty stage (a canvas, no parts, no crash)", empty.live && empty.canvas && empty.rows === 0, JSON.stringify(empty));
  await push([{ op: "add", part: P("hub", "sphere", [0.4], [0, 0, 0]), stack: ["sphere"] }], 600);
  await push([{ op: "add", part: P("arm", "capsule", [0.08, 0.9], [0.7, 0, 0], { rot: [0, 0, 90] }), stack: ["capsule", "x6 radial"] }, { op: "add", part: P("tip", "cone", [0.1, 0.3], [1.2, 0, 0]), stack: ["cone"] }], 1500);
  const mid = await fr().evaluate(() => ({ rows: document.querySelectorAll(".nx3d-layer").length, chips: [...document.querySelectorAll(".nx3d-chip")].map((c) => c.textContent), badge: document.querySelector(".nx3d-live-badge")?.textContent }));
  // the live view shows ONE quiet state ("Building…"), never the list of parts it is building
  check("live 3D: while parts stream in, only the building state shows (no part list)", mid.rows === 0 && mid.chips.length === 0 && /Building/.test(mid.badge), JSON.stringify(mid));
  await push([{ op: "remove", id: "tip" }], 900);
  check("live 3D: removing a part keeps the view quiet (no part list appears)", await fr().evaluate(() => document.querySelectorAll(".nx3d-layer").length === 0 && !!document.querySelector(".nx3d-live-badge")));
  const final = normalizeScene3D({ parts: [P("hub", "sphere", [0.4], [0, 0, 0]), P("arm", "capsule", [0.08, 0.9], [0.7, 0, 0], { rot: [0, 0, 90] })] });
  await push([{ op: "set", spec: final }], 5000);
  const end = await fr().evaluate(() => ({ ready: document.querySelector(".nx3d").hasAttribute("data-nx3d-ready"), live: !!document.querySelector(".nx3d").__nx3dLive, canvases: document.querySelectorAll("canvas").length, scenes: window.NX3D.scenes.filter((s) => s.ready).length }));
  check("live 3D: the final scene crossfades in; one canvas, one ready scene, the live viewer is gone", end.ready && !end.live && end.canvases === 1 && end.scenes === 1, JSON.stringify(end));
  await push([{ op: "update", part: { ...P("hub", "sphere", [0.7], [0, 0, 0]), color: "#d97757" }, stack: ["sphere"] }], 2200);
  const edit = await fr().evaluate(() => ({ live: !!document.querySelector(".nx3d").__nx3dLive, badge: document.querySelector(".nx3d-live-badge")?.textContent }));
  check("live 3D: an edit overlays the finished scene as a live copy", edit.live && /Editing/.test(edit.badge) && errs.length === 0, JSON.stringify({ edit, errs: errs.slice(0, 2) }));
  await page.close();
}
// ---- 8f. labels never sit on the model: with labels "all" the callouts go to the sides with leader lines; Expand is in the toolbar
{
  const spec = normalizeScene3D({ asset: "car", labels: "all" });
  const { page, errors } = await scenePage([spec], { vw: 900 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => { const st = document.querySelector(".nx3d-stage").getBoundingClientRect(); const L = [...document.querySelectorAll(".nx3d-label")].filter((l) => l.style.visibility === "visible").map((l) => l.getBoundingClientRect()); const mid = st.left + st.width / 2; return { n: L.length, lines: document.querySelectorAll(".nx3d-lines line").length, inMiddle: L.filter((b) => b.left < mid + 40 && b.right > mid - 40).length, sides: new Set(L.map((b) => (b.left + b.right) / 2 < mid ? "L" : "R")).size, buttons: [...document.querySelectorAll(".nx3d-btn")].map((b) => b.textContent) }; });
  check("labels sit in side columns with leader lines, none stacked over the model", r.n >= 5 && r.lines >= r.n && r.inMiddle === 0 && r.sides === 2 && errors.length === 0, JSON.stringify(r));
  await page.close();
}
// ---- 8g. motion rules: rigid spin (children of a wheel keep their distance to the axle), hinges swing about their edge and return
{
  const spec = normalizeScene3D({ asset: "bicycle", parts: [{ id: "door", type: "box", size: [0.5, 0.8, 0.03], pos: [1.6, 0.4, 0], anim: { type: "swing", axis: "y", amp: 60, speed: 3, pivot: "@door.left" } }] });
  const { page, errors } = await scenePage([spec]);
  const sample = () => page.evaluate(() => { const s = window.NX3D.scenes[0]; const w = (id) => { const m = s.nodes[id].userData.mesh; m.updateMatrixWorld(true); const v = m.position.clone(); m.getWorldPosition(v); return v.toArray(); }; const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); const hub = w("rear-wheel"), bb = w("bottom-bracket"); return { spoke: w("rear-spoke"), sd: d(w("rear-spoke"), hub), td: d(w("rear-spoke-5"), hub), pd: d(w("pedal"), bb), door: w("door"), hingeEdge: (() => { const m = s.nodes.door.userData.mesh; const v = m.position.clone().set(-0.25, 0, 0); m.localToWorld(v); return v.toArray(); })() }; });
  const a = await sample(); await page.waitForTimeout(500); const b = await sample();
  const moved = Math.hypot(a.spoke[0] - b.spoke[0], a.spoke[1] - b.spoke[1]);
  check("motion: spokes and pedals turn rigidly about their axles (constant distance), and actually move", moved > 0.01 && Math.abs(a.sd - b.sd) < 1e-3 && Math.abs(a.td - b.td) < 1e-3 && Math.abs(a.pd - b.pd) < 1e-3 && errors.length === 0, JSON.stringify({ a, b, moved }));
  const doorMoved = Math.hypot(a.door[0] - b.door[0], a.door[2] - b.door[2]);
  check("motion: a hinge swings about its edge (the hinge line stays put while the door moves)", doorMoved > 0.01 && Math.hypot(a.hingeEdge[0] - b.hingeEdge[0], a.hingeEdge[2] - b.hingeEdge[2]) < 1e-3, JSON.stringify({ a: [a.door, a.hingeEdge], b: [b.door, b.hingeEdge] }));
  await page.close();
}
// ---- 8h. keyframe timeline: the rocket climbs, the sky darkens, the camera rides along; no errors
{
  const spec = normalizeScene3D({ view: "front", environment: { sky: "#8ec5ff", ground: "#3d5a3a", stars: true },
    parts: [{ id: "pad", group: "pad", type: "cylinder", size: [1.4, 1.6, 0.3], pos: [0, 0.15, 0] }, { id: "body", group: "rocket", type: "cylinder", size: [0.3, 0.3, 2.6], pos: [0, 1.6, 0] }, { id: "nose", group: "rocket", type: "cone", size: [0.3, 0.8], pos: "@body.end" }],
    timeline: { duration: 6, loop: false, tracks: [{ target: "rocket", keys: [{ t: 0, pos: [0, 0, 0] }, { t: 5, pos: [0, 40, 0], ease: "in" }] }, { target: "camera", follow: "rocket", offset: [6, 2, 9] }, { target: "sky", keys: [{ t: 1, color: "#8ec5ff" }, { t: 5, color: "#050611" }] }] } });
  const { page, errors } = await scenePage([spec]);
  const a = await page.evaluate(() => { const s = window.NX3D.scenes[0]; return { y: s.nodes.body.position.y, cam: s.camera.position.y }; });
  await page.waitForTimeout(3500);
  const b = await page.evaluate(() => { const s = window.NX3D.scenes[0]; return { y: s.nodes.body.position.y, cam: s.camera.position.y, pad: s.nodes.pad.position.y }; });
  check("timeline: the rocket climbs, the pad stays, the camera follows", b.y > a.y + 3 && b.cam > a.cam + 2 && Math.abs(b.pad) < 1e-6 && errors.length === 0, JSON.stringify({ a, b, errors: errors.slice(0, 2) }));
  await page.close();
}
// ---- 8h2. keyframes: a story-driven timeline waits for play; the tester samples key times through the viewer's camera
{
  const base = { environment: { sky: "#8ec5ff", ground: "#3d5a3a" }, parts: [{ id: "pad", group: "pad", type: "cylinder", size: [1.4, 1.6, 0.3], pos: [0, 0.15, 0] }, { id: "body", group: "rocket", type: "cylinder", size: [0.3, 0.3, 2.6], pos: [0, 1.6, 0] }, { id: "nose", group: "rocket", type: "cone", size: [0.3, 0.8], pos: "@body.end" }] };
  const story = normalizeScene3D({ ...base, steps: [{ title: "Pad", text: "On the pad." }, { title: "Climb", text: "It climbs." }], timeline: { duration: 6, loop: false, tracks: [{ target: "rocket", keys: [{ t: 0, pos: [0, 0, 0] }, { t: 5, pos: [0, 40, 0] }] }] } });
  const { page, errors } = await scenePage([story]);
  const y0 = await page.evaluate(() => window.NX3D.scenes[0].nodes.body.position.y);
  await page.waitForTimeout(1500);
  const y1 = await page.evaluate(() => window.NX3D.scenes[0].nodes.body.position.y);
  check("a story-driven timeline holds the whole model still until play", Math.abs(y1 - y0) < 1e-6 && errors.length === 0, JSON.stringify({ y0, y1, errors: errors.slice(0, 2) }));
  const s = await page.evaluate(() => { const sc = window.NX3D.scenes[0]; const f = sc.timeline.sample(5, 120); const back = sc.nodes.body.position.y; return { keys: sc.timeline.keyTimes, off: f.groups.rocket && f.groups.rocket.onScreen, c: f.groups.rocket && f.groups.rocket.c, back }; });
  check("keyframe sample: without a follow camera the rocket leaves the view at 5s, and the scene is restored after sampling", s.off === false && s.c[1] > 30 && Math.abs(s.back - y0) < 1e-6 && s.keys.includes(5), JSON.stringify(s));
  await page.close();
  const followed = normalizeScene3D({ ...base, timeline: { duration: 6, loop: false, tracks: [{ target: "rocket", keys: [{ t: 0, pos: [0, 0, 0] }, { t: 5, pos: [0, 40, 0] }] }, { target: "camera", follow: "rocket", offset: [6, 2, 9] }] } });
  const two = await scenePage([followed]);
  const f2 = await two.page.evaluate(() => window.NX3D.scenes[0].timeline.sample(5, 120));
  check("keyframe sample: with a follow camera the rocket stays in view at 5s", f2.groups.rocket.onScreen === true && f2.groups.rocket.c[1] > 30, JSON.stringify(f2.groups.rocket));
  await two.page.close();
}
// ---- 8h3. camera constraint: while the story plays the animation, the camera binds to the focused, moving part and keeps it framed
{
  const spec = normalizeScene3D({ environment: { sky: "#8ec5ff", ground: "#3d5a3a" },
    parts: [{ id: "pad", group: "pad", type: "cylinder", size: [1.4, 1.6, 0.3], pos: [0, 0.15, 0] }, { id: "body", group: "rocket", type: "cylinder", size: [0.3, 0.3, 2.6], pos: [0, 1.6, 0] }, { id: "nose", group: "rocket", type: "cone", size: [0.3, 0.8], pos: "@body.end" }],
    steps: [{ title: "Lift-off", text: "The engines light and the rocket climbs.", focus: "rocket", at: 0, ms: 2500 }, { title: "Climb", text: "Faster and faster.", focus: "rocket", at: 2.5, ms: 2500 }],
    timeline: { duration: 5, loop: false, tracks: [{ target: "rocket", keys: [{ t: 0, pos: [0, 0, 0] }, { t: 5, pos: [0, 30, 0], ease: "in" }] }] } });
  const doc = buildSrcDoc(new TemplateRegistry(builtinSources()).render("scene3d", spec), { sanitizeOptions: { allowScripts: true, allowForms: true, allowInlineStyles: true, allowStyleTags: true }, camouflage: true });
  const page = await testPage({ viewport: { width: 760, height: 760 } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent(`<body style="margin:0;background:#0b0b12"><iframe id=f sandbox="allow-scripts" style="width:720px;height:720px;border:0"></iframe></body>`);
  await page.evaluate((d) => { document.getElementById("f").srcdoc = d; }, doc);
  const frame = await (await page.waitForSelector("#f")).contentFrame();
  await frame.waitForSelector("[data-nx3d-ready]", { timeout: 60000 });
  await frame.click(".nx-story-play"); await page.waitForTimeout(4200);
  const r = await frame.evaluate(() => { const s = window.NX3D.scenes[0]; s.root.updateMatrixWorld(true); const p = s.nodes.body.getWorldPosition(s.camera.position.clone()); s.camera.updateMatrixWorld(true); const pr = p.clone().project(s.camera); return { body: +p.y.toFixed(2), target: +s.controls.target.y.toFixed(2), onScreen: Math.abs(pr.x) <= 1 && Math.abs(pr.y) <= 1 }; });
  check("camera constraint: the climbing rocket stays framed (the camera travels with the focused part)", r.body > 6 && r.onScreen && Math.abs(r.target - r.body) < Math.max(3, r.body * 0.35) && errors.length === 0, JSON.stringify({ r, errors: errors.slice(0, 2) }));
  await page.close();
}
// ---- 8h4. rigid assemblies: a spinning radial fan stays a fan (blades keep their distances while turning)
{
  const spec = normalizeScene3D({ parts: [{ id: "hub", type: "cylinder", size: [0.3, 0.3, 0.4], axis: "z" }, { id: "blade", type: "box", size: [0.12, 1.1, 0.03], pos: [0, 0.7, 0], anim: { type: "spin", axis: "z", speed: 3 } }], ops: [{ op: "radial", of: "blade", count: 8, axis: "z" }] });
  const { page, errors } = await scenePage([spec]);
  const geom = () => page.evaluate(() => { const s = window.NX3D.scenes[0]; s.root.updateMatrixWorld(true); const ids = Object.keys(s.nodes).filter((k) => k.startsWith("blade")).sort(); const P = ids.map((k) => { const m = s.nodes[k].userData.mesh; const v = m.getWorldPosition(m.position.clone()); return [v.x, v.y, v.z]; }); const hub = s.nodes.hub.userData.mesh.getWorldPosition(s.nodes.hub.userData.mesh.position.clone()); const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); return { r: P.map((p) => +d(p, [hub.x, hub.y, hub.z]).toFixed(3)), gap: +d(P[0], P[1]).toFixed(3), angle: Math.atan2(P[0][1] - hub.y, P[0][0] - hub.x) }; });
  const a = await geom(); await page.waitForTimeout(900); const b = await geom();
  const rigid = b.r.every((x) => Math.abs(x - a.r[0]) < 0.01) && Math.abs(a.gap - b.gap) < 0.01;
  check("rigid assembly: the spinning fan turns as one (every blade keeps its distance from the hub and its neighbour)", rigid && Math.abs(a.angle - b.angle) > 0.05 && errors.length === 0, JSON.stringify({ a, b, errors: errors.slice(0, 2) }));
  await page.close();
}
// ---- 8h5. an enclosure is see-through (what it encloses can be explained), and a long machine is never framed end-on by default
{
  const jet = { view: "front", parts: [
    { id: "casing", type: "cylinder", size: [1.5, 1.5, 6.4], axis: "z", modifiers: [{ mod: "shell", t: 0.06 }], label: "Casing" },
    { id: "fan", type: "cylinder", size: [1.2, 1.2, 0.3], axis: "z", pos: [0, 0, -2.6], label: "Fan" },
    { id: "compressor", type: "cylinder", size: [0.8, 0.6, 1.6], axis: "z", pos: [0, 0, -1], label: "Compressor" },
    { id: "turbine", type: "cylinder", size: [0.9, 0.9, 0.8], axis: "z", pos: [0, 0, 2], label: "Turbine" },
  ] };
  const solid = { ...jet, parts: jet.parts.map((p) => (p.id === "casing" ? { ...p, seeThrough: false } : p)) };
  const { page, errors } = await scenePage([normalizeScene3D(jet), normalizeScene3D(solid)]);
  const info = await page.evaluate(() => window.NX3D.scenes.map((s) => ({ view: s.spec.view, see: Object.values(s.nodes).filter((n) => n.userData.seeThrough).map((n) => n.userData.id), op: s.nodes.casing.userData.mesh.material.opacity })));
  check("enclosure: a casing holding labelled parts is drawn see-through; seeThrough:false keeps it solid", info[0].see.join() === "casing" && info[0].op < 0.5 && info[1].see.length === 0 && info[1].op === 1 && errors.length === 0, JSON.stringify({ info, errors: errors.slice(0, 2) }));
  check("framing: a long machine asked for end-on ('front' down its axis) opens at iso instead", info[0].view === "iso", JSON.stringify(info));
  await page.close();
}
// ---- 8h6. path tracks: a car rides a ribbon that curls over (wheels stay on the surface upside down), lets go, and rolls upright
{
  const ramp = { id: "ramp", type: "ribbon", size: [3, 0.2], color: "#9aa4b2", points: [[-6, 0, 0], [0, 0, 0], { arc: { center: [0, 3, 0], radius: 3, from: -90, to: 150, axis: "z" } }] };
  const car = { id: "car", type: "box", size: [2, 0.6, 1], pos: [-5, 0.4, 0], color: "#f5f5f5" };
  const marker = { id: "post", type: "box", size: [0.4, 0.4, 0.4], pos: [8, 0.2, 4] };
  const spec = (track) => normalizeScene3D({ parts: [ramp, car, marker], timeline: { duration: 10, tracks: [{ target: "car", path: "@ramp", ride: 0.4, ...track, keys: [{ t: 0, along: 0 }, { t: 10, along: 1, ease: "linear" }, ...(track.extraKeys ?? [])] }] } });
  const { page, errors } = await scenePage([spec({}), spec({ faceUntil: 0.5 }), spec({ extraKeys: [{ t: 0, rot: [0, 0, 0] }, { t: 10, rot: [180, 0, 0], ease: "linear" }] })]);
  const probe = (i, t) => page.evaluate(([i, t]) => {
    const p = window.NX3D.scenes[i].timeline.pose(t, ["car"]).car, [x, y, z, w] = p.quat;
    // the car's local up (0, 1, 0) rotated by its orientation
    const up = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
    return { c: p.pos, up, q: p.quat };
  }, [i, t]);
  const L = 6 + 3 * (240 * Math.PI / 180), atTop = (6 + 3 * Math.PI) / L; // along at the top of the curl (angle 90)
  const top = await probe(0, atTop * 10), start = await probe(0, 0);
  const dTop = Math.hypot(top.c[0], top.c[1] - 3, top.c[2]);
  check("path track: at the top of the curl the car is upside down with its wheels on the surface (radius - ride from the centre)", top.up[1] < -0.95 && Math.abs(dTop - 2.6) < 0.12 && Math.abs(start.c[1] - 0.4) < 0.05 && Math.abs(start.c[0] + 6) < 0.05, JSON.stringify({ top, dTop, start }));
  const held = await probe(1, 5), later = await probe(1, atTop * 10);
  const sameQ = Math.abs(held.q.reduce((s, v, k) => s + v * later.q[k], 0)) > 0.999;
  check("path track: faceUntil freezes the facing where it lets go (it keeps travelling along the path)", sameQ && Math.hypot(later.c[0] - held.c[0], later.c[1] - held.c[1]) > 1, JSON.stringify({ held, later }));
  const plain = await probe(0, 1), rolled = await probe(2, 1);
  // on the flat approach (t = 1, along 0.1) the plain car is upright; with rot keys it has rolled 18 degrees about its forward (x) axis
  const tilt = Math.acos(Math.max(-1, Math.min(1, rolled.up[1]))) * 180 / Math.PI;
  check("path track: rot keys turn the car in its own frame (a roll about its forward axis)", plain.up[1] > 0.999 && Math.abs(tilt - 18) < 2 && Math.abs(rolled.up[0]) < 0.02 && errors.length === 0, JSON.stringify({ plain, rolled, tilt, errors: errors.slice(0, 2) }));
  await page.close();
}
// ---- 8h7. the Roadster ramp demo (test/fixtures/roadster-ramp.json): climbs a curling ribbon, hangs upside down, lets go, rolls
// upright with its jets and lands on its wheels; built only from general tools (ribbon, path track, faceUntil, rot, opacity)
{
  const { readFileSync } = await import("node:fs");
  const spec = normalizeScene3D(JSON.parse(readFileSync(join(here, "../fixtures/roadster-ramp.json"), "utf8")));
  const { page, errors } = await scenePage([spec], { vw: 900 });
  const at = (t) => page.evaluate((t) => { const p = window.NX3D.scenes[0].timeline.pose(t, ["body", "wheel-fl", "wheel-rr"]); const [x, y, z, w] = p.body.quat; return { body: p.body.pos, up: 1 - 2 * (x * x + z * z), wheels: [p["wheel-fl"].pos[1], p["wheel-rr"].pos[1]] }; }, t);
  const climb = await at(4), top = await at(8), landed = await at(13), jets = await page.evaluate(() => { const sc = window.NX3D.scenes[0]; sc.timeline.seek(10.5); const m = sc.nodes.jet.userData.mesh.material; const o = m.opacity; sc.timeline.seek(2); return [o, sc.nodes.jet.userData.mesh.material.opacity]; });
  check("roadster ramp: tilted on the climb, upside down at the top, upright on its wheels after landing; jets only while falling", climb.up > 0.3 && climb.up < 0.95 && top.up < -0.95 && landed.up > 0.99 && landed.wheels.every((y) => y < landed.body[1] + 0.5 && y > -0.05) && jets[0] > 0.5 && jets[1] < 0.05 && errors.length === 0, JSON.stringify({ climb, top, landed, jets, errors: errors.slice(0, 2) }));
  await page.close();
}
// ---- 8h8. CAD primitives render as real geometry: a toothed gear (teeth + bore), a plate with holes, an SVG outline with an arc,
// and a custom point-by-point mesh; each has triangles and a finite, non-empty size.
{
  const spec = normalizeScene3D({ parts: [
    { id: "gear", type: "gear", size: [0.6, 0.15, 18, 0.12], pos: [-1.6, 0.8, 0] },
    { id: "plate", type: "extrude", depth: 0.1, points: [[-0.6, -0.4], [0.6, -0.4], [0.6, 0.4], [-0.6, 0.4]], holes: [[[-0.2, -0.15], [0.2, -0.15], [0.2, 0.15], [-0.2, 0.15]]], pos: [0, 0.8, 0] },
    { id: "arc", type: "extrude", depth: 0.2, svg: "M0 0 L1 0 A0.5 0.5 0 0 1 1 1 L0 1 Z", pos: [1.2, 0.4, 0] },
    { id: "tet", type: "polymesh", vertices: [[0, 0.5, 0], [-0.4, -0.3, 0.3], [0.4, -0.3, 0.3], [0, -0.3, -0.4]], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]], pos: [0, 2, 0] },
  ] });
  const { page, errors } = await scenePage([spec]);
  const geo = await page.evaluate(() => { const sc = window.NX3D.scenes[0]; const out = {}; for (const id of ["gear", "plate", "arc", "tet"]) { const m = sc.nodes[id]?.userData.mesh; const g = m?.geometry; if (!g) { out[id] = null; continue; } g.computeBoundingBox(); const b = g.boundingBox; out[id] = { tris: (g.index ? g.index.count : g.attributes.position.count) / 3, w: +(b.max.x - b.min.x).toFixed(3), h: +(b.max.y - b.min.y).toFixed(3), d: +(b.max.z - b.min.z).toFixed(3) }; } return out; });
  const solid = (g) => g && g.tris > 3 && [g.w, g.h, g.d].every((v) => Number.isFinite(v) && v > 0.01);
  // A gear with 18 teeth: its tip diameter is about 2(r + m) where m = 2r/N; a plain disc would be exactly 2r.
  const tip = 2 * (0.6 + (2 * 0.6) / 18);
  check("CAD primitives: gear has teeth (tip diameter > pitch), holed plate, SVG arc outline and custom polymesh all render as solids", ["gear", "plate", "arc", "tet"].every((k) => solid(geo[k])) && Math.abs(geo.gear.w - tip) < 0.06 && geo.gear.tris > 18 * 4 && geo.plate.tris > 12 && errors.length === 0, JSON.stringify({ geo, tip, errors: errors.slice(0, 2) }));
  await page.close();
}
// ---- 8h9. rigs in the real renderer: every DNA rung points at its own two beads (angles past 200 degrees once bent them), and a knob
// written in world space on a swinging door moves with the door.
{
  const { page, errors } = await scenePage([normalizeScene3D({ asset: "dna" })]);
  const worst = await page.evaluate(() => {
    const sc = window.NX3D.scenes[0], N = sc.nodes; let worst = 0;
    const W = (n) => { const m = n.userData.mesh || n; m.updateWorldMatrix(true, false); return m.localToWorld(m.position.clone().set(0, 0, 0)); };
    for (let i = 0; i < 22; i++) {
      const a = W(N["strand-a-" + i]), b = W(N["strand-b-" + i]), m = N["rung-" + i].userData.mesh;
      const axis = m.localToWorld(m.position.clone().set(0, 1, 0)).sub(W(N["rung-" + i])).normalize(), ab = b.clone().sub(a).normalize();
      worst = Math.max(worst, Math.acos(Math.min(1, Math.abs(ab.dot(axis)))) * 180 / Math.PI);
    }
    return worst;
  });
  check("DNA: every rung is aligned with its own pair of beads (worst misalignment under 1 degree)", worst < 1 && errors.length === 0, JSON.stringify({ worst, errors: errors.slice(0, 2) }));
  await page.close();
  const door = normalizeScene3D({ space: "world", parts: [
    { id: "door", type: "box", size: [0.9, 2, 0.06], pos: [0.45, 1, 0], timelineHint: 1 },
    { id: "knob", type: "sphere", size: [0.05], parent: "door", pos: [0.8, 1, 0.06] },
  ], timeline: { duration: 2, tracks: [{ target: "door", keys: [{ t: 0, rot: [0, 0, 0] }, { t: 2, rot: [0, -80, 0] }] }] } });
  const d = await scenePage([door]);
  const follow = await d.page.evaluate(() => {
    const sc = window.NX3D.scenes[0]; const W = (id) => { const m = sc.nodes[id].userData.mesh; m.updateWorldMatrix(true, false); return m.localToWorld(m.position.clone().set(0, 0, 0)); };
    sc.timeline.seek(0); const k0 = W("knob"), d0 = W("door"); sc.timeline.seek(2); const k1 = W("knob"), d1 = W("door");
    return { moved: k0.distanceTo(k1), gap0: k0.distanceTo(d0), gap1: k1.distanceTo(d1) };
  });
  check("door: the knob swings with the door and stays the same distance from it", follow.moved > 0.2 && Math.abs(follow.gap0 - follow.gap1) < 1e-3 && d.errors.length === 0, JSON.stringify({ follow, errors: d.errors.slice(0, 2) }));
  await d.page.close();
}
// ---- 8h10. live links in the real engine: as the elbow flexes the biceps keeps both ends on its anchors, shortens and bulges; and the
// contact sheet the reviewer sees renders six views plus animation frames in one image.
{
  const arm = normalizeScene3D({ asset: "human-arm" });
  const { page, errors } = await scenePage([arm]);
  const r = await page.evaluate(() => {
    const sc = window.NX3D.scenes[0], N = sc.nodes, L = sc.spec.parts.find((p) => p.id === "biceps").link;
    const at = (t) => {
      sc.timeline.seek(t);
      const m = N.biceps.userData.mesh; m.updateWorldMatrix(true, false);
      const v = (x, y, z) => m.position.clone().set(x, y, z);
      const pa = v(...L.a.local).applyMatrix4(N[L.a.id].userData.mesh.matrixWorld), pb = v(...L.b.local).applyMatrix4(N[L.b.id].userData.mesh.matrixWorld);
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); const bb = m.geometry.boundingBox;
      const e0 = v(0, bb.min.y, 0).applyMatrix4(m.matrixWorld), e1 = v(0, bb.max.y, 0).applyMatrix4(m.matrixWorld);
      return { len: pa.distanceTo(pb), gap: Math.min(e0.distanceTo(pa) + e1.distanceTo(pb), e0.distanceTo(pb) + e1.distanceTo(pa)), thick: m.scale.x };
    };
    const rest = at(0), flexed = at(2.0), sheet = sc.sheet({ cell: 160 });
    return { rest, flexed, sheet: { views: sheet.views, frames: sheet.frames, ok: /^data:image\/jpeg;base64,/.test(sheet.png || "") } };
  });
  check("live link: the biceps stays on both anchors as the elbow flexes, shortens and bulges", r.rest.gap < 1e-3 && r.flexed.gap < 1e-3 && r.flexed.len < r.rest.len - 0.1 && r.flexed.thick > r.rest.thick && errors.length === 0, JSON.stringify({ r, errors: errors.slice(0, 2) }));
  check("contact sheet: six views and six animation frames in one image", r.sheet.views === 6 && r.sheet.frames === 6 && r.sheet.ok, JSON.stringify(r.sheet));
  await page.close();
}
// ---- 8i. numbered annotations: 1, 2, 3...; hover highlights; click zooms in and opens an explanation card; close returns home
{
  const spec = normalizeScene3D({ labels: "callout", parts: [{ id: "body", group: "body", label: "Body", desc: "The main tube that holds the fuel.", type: "cylinder", size: [0.3, 0.3, 2.4], pos: [0, 1.2, 0] }, { id: "nose", group: "nose", label: "Nose cone", desc: "Cuts through the air.", type: "cone", size: [0.3, 0.7], pos: "@body.end" }, { id: "fin", group: "fins", label: "Fins", type: "box", size: [0.04, 0.5, 0.4], pos: [0.4, 0.3, 0] }] });
  const { page, errors } = await scenePage([spec]);
  const nums = await page.evaluate(() => [...document.querySelectorAll(".nx3d-label .nx3d-num")].map((n) => n.textContent));
  check("annotations are numbered in order", nums.join() === "1,2,3", nums.join());
  const d0 = await page.evaluate(() => window.NX3D.scenes[0].camera.position.distanceTo(window.NX3D.scenes[0].controls.target));
  await page.hover(".nx3d-stage", { position: { x: 30, y: 200 } }); await page.waitForTimeout(250);
  await page.click(".nx3d-label:has-text('Nose cone')"); await page.waitForTimeout(1300);
  const open = await page.evaluate(() => ({ card: document.querySelector(".nx3d-info")?.textContent || "", d: window.NX3D.scenes[0].camera.position.distanceTo(window.NX3D.scenes[0].controls.target), pressed: document.querySelector(".nx3d-label[aria-pressed=true]")?.textContent }));
  check("clicking an annotation zooms to the part and opens its explanation card", /Cuts through the air/.test(open.card) && /2/.test(open.card) && open.d < d0 - 0.2 && /Nose cone/.test(open.pressed || ""), JSON.stringify({ open, d0 }));
  await page.click(".nx3d-info-x"); await page.waitForTimeout(900);
  const closed = await page.evaluate(() => ({ card: !!document.querySelector(".nx3d-info"), d: window.NX3D.scenes[0].camera.position.distanceTo(window.NX3D.scenes[0].controls.target) }));
  check("closing the card returns to the whole model", !closed.card && Math.abs(closed.d - d0) < d0 * 0.15 && errors.length === 0, JSON.stringify({ closed, d0, errors: errors.slice(0, 2) }));
  await page.close();
}
// ---- 9. narrated scenes show the WHOLE model at rest (before play and after the last step), in the host's font
{
  const spec = normalizeScene3D({ asset: "rocket", steps: [{ title: "One", text: "First stage.", focus: ["stage1"], ms: 300 }, { title: "Two", text: "Second stage.", focus: ["stage2"], ms: 300 }, { title: "Three", text: "Engines.", focus: ["engines"], ms: 300 }] });
  const reg = new TemplateRegistry({ ...builtinSources() });
  const doc = buildSrcDoc(reg.render("scene3d", spec), { sanitizeOptions: { allowScripts: true, allowForms: true, allowInlineStyles: true, allowStyleTags: true }, camouflage: true, theme: { colorScheme: "dark", background: "#212121", foreground: "#ececec", primary: "#d97757", accent: "#6a9bcc", fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif' } });
  const page = await testPage({ viewport: { width: 390, height: 800 } });
  await page.setContent(`<body style="margin:0;background:#212121"><iframe id=f style="width:390px;height:760px;border:0" sandbox="allow-scripts" srcdoc="${doc.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"></iframe></body>`);
  let f; for (let i = 0; i < 60; i++) { f = page.frames().find((x) => x !== page.mainFrame()); if (f && await f.evaluate(() => !!document.querySelector("[data-nx3d-ready]")).catch(() => false)) break; await page.waitForTimeout(500); }
  await page.waitForTimeout(800);
  const state = () => f.evaluate(() => { const s = window.NX3D.scenes[0]; const mats = new Set(); s.root.traverse((o) => o.isMesh && !o.userData.isOutline && o.material && mats.add(o.material)); const dim = [...mats].filter((m) => m.transparent && m.opacity < 0.9 && !m.userData.baseTransparent).length; const d = s.camera.position.distanceTo(s.controls.target); return { dim, framing: s.framing(), dist: d, font: getComputedStyle(document.querySelector(".nx3d-label") || document.querySelector(".nx3d-bar")).fontFamily, hidden: Object.values(s.nodes).filter((n) => !n.visible).length }; });
  const before = await state();
  check("narrated 3D before play: the whole model is framed, nothing dimmed", before.dim === 0 && before.framing >= 0.7 && before.hidden === 0, JSON.stringify(before));
  check("generative UI text uses the host font, not the browser's serif", /Inter|sans/i.test(before.font) && !/^"?Times/i.test(before.font), before.font);
  await f.evaluate(() => document.querySelector(".nx-story-play").click());
  await page.waitForTimeout(500);
  const mid = await state();
  await f.waitForFunction(() => !document.querySelector(".nx3d").hasAttribute("data-playing"), null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const after = await state();
  check("narrated 3D after the last step: back to the whole model at full opacity", after.dim === 0 && after.framing >= 0.7 && Math.abs(after.dist - before.dist) < before.dist * 0.15, JSON.stringify({ mid, after, before }));
  await page.close();
}
// Frames are sized by their content: a frame that starts tall shrinks to a short chip row, re-fits when the width changes, and a
// Mermaid diagram renders and grows the frame to fit it.
{
  const page = await testPage();
  const html = `<div class="nx-row nx-gap-2"><button class="nx-btn">One</button><button class="nx-btn">Two</button></div><p id="long" style="margin:8px 0 0">${"word ".repeat(80)}</p><pre class="nx-diagram" data-title="Flow">flowchart TD\n  A[Start] --> B{Ok?}\n  B -- yes --> C([Done])</pre>`;
  const doc = buildSrcDoc(html, { sanitizeOptions: { allowScripts: true, allowInlineStyles: true, allowStyleTags: true }, camouflage: true });
  // Hosted from a file: Chrome 158 aborts (FATAL has_site_) on sandboxed srcdoc frames inside Playwright's about:blank setContent page.
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const hostFile = join(mkdtempSync(join(tmpdir(), "nx-fit-")), "host.html");
  writeFileSync(hostFile, `<!doctype html><body style="margin:0;background:#212121"><iframe id=f style="width:700px;height:900px;border:0" sandbox="allow-scripts" srcdoc="${doc.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"></iframe><script>window.h=[];addEventListener("message",e=>{if(e.data&&e.data.type==="netra-artifact:resize"){h.push(e.data.height);document.getElementById("f").style.height=e.data.height+"px"}})</script></body>`);
  await page.goto(`file://${hostFile}`);
  await page.waitForTimeout(1500);
  const frame = page.frames().find((x) => x !== page.mainFrame());
  const content = () => frame.evaluate(() => Math.ceil(document.body.getBoundingClientRect().bottom));
  const host = () => page.evaluate(() => document.getElementById("f").getBoundingClientRect().height);
  let c = await content(), hh = await host();
  const fits = (frameH, contentH) => frameH >= contentH && frameH - contentH <= 12; // never clipped; at most a bottom margin of slack
  check("a frame that starts tall shrinks to its content (no blank space)", fits(hh, c) && hh < 900, `frame ${hh} content ${c}`);
  await page.evaluate(() => { document.getElementById("f").style.width = "320px"; });
  await page.waitForTimeout(800);
  c = await content(); hh = await host();
  check("on a phone width the frame re-fits its reflowed content", fits(hh, c), `frame ${hh} content ${c}`);
  await frame.waitForFunction(() => document.querySelector(".nx-diagram[data-nx-done]"), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const state = await frame.evaluate(() => document.querySelector(".nx-diagram")?.getAttribute("data-state"));
  c = await content(); hh = await host();
  check("a Mermaid diagram renders and the frame grows to fit it", state === "ready" && fits(hh, c), `state ${state} frame ${hh} content ${c}`);
  await page.close();
}
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} browser checks passed`);
process.exit(failed.length ? 1 : 0);
