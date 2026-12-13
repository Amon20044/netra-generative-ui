// Performance budgets. Generous (5-10x headroom) so they catch accidental O(n^2) or sync work, not CI noise.
import test from "node:test";
import assert from "node:assert/strict";
import { TemplateRegistry, builtinSources, normalizeScene3D, resolveIcons, resolveIcon, planByRules, StreamingFlowParser, sanitizeHtml, THREE_ENGINE_SOURCE } from "../dist/index.js";
import { buildSrcDoc } from "../dist/iframe/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { ctx, collect, chunks } from "./support/helpers.mjs";

const time = (fn, n = 1) => { const t = performance.now(); for (let i = 0; i < n; i++) fn(i); return (performance.now() - t) / n; };

test("budgets for the deterministic hot paths", () => {
  const reg = new TemplateRegistry(builtinSources());
  const items = Array.from({ length: 200 }, (_, i) => ({ label: "L" + i, value: i, delta: 0.1, icon: "gauge" }));
  assert.ok(time(() => reg.render("stat-grid", { items }), 5) < 120, "200 stat cards render fast");
  assert.ok(time(() => normalizeScene3D({ asset: "train", params: { cars: 4 } }), 50) < 5, "a 76-part train normalises in ms");
  assert.ok(time(() => planByRules(ctx("explain how a rocket works", { hasSearch: true })), 2000) < 0.2, "the director takes microseconds");
  assert.ok(time((i) => resolveIcon("icon-" + i), 300) < 8, "unknown icon prediction is bounded");
  assert.ok(time(() => resolveIcons('<span data-icon="rocket"></span>'.repeat(100)), 50) < 3, "100 icon placeholders");
  const doc = "<p>x</p>".repeat(3000);
  assert.ok(time(() => sanitizeHtml(doc, {}), 5) < 120, "sanitizing a 24KB document");
  assert.ok(time(() => buildSrcDoc(reg.render("stat-grid", { items: items.slice(0, 12) }), { sanitizeOptions: { allowForms: true } }), 50) < 5, "a paint's srcdoc build");
});

test("streaming a 1MB answer in 64-byte chunks stays linear", () => {
  const big = "Intro. " + '<netra-ui title="x"><div>' + "<p>row</p>".repeat(100_000) + "</div></netra-ui>" + " outro";
  const ms = time(() => { const p = new StreamingFlowParser(); for (let i = 0; i < big.length; i += 64) p.feed(big.slice(i, i + 64)); p.flush(); });
  assert.ok(ms < 800, `1MB parsed in ${ms.toFixed(0)}ms`);
  const half = time(() => { const p = new StreamingFlowParser(); const s = big.slice(0, big.length / 2); for (let i = 0; i < s.length; i += 64) p.feed(s.slice(i, i + 64)); p.flush(); });
  assert.ok(ms < half * 4.5 + 30, `linear scaling: ${half.toFixed(0)}ms for half, ${ms.toFixed(0)}ms for all`);
});

test("end-to-end server pipeline overhead (director + prompt + parse + render, model excluded) is small", async () => {
  const model = 'Intro text. <netra-ui title="s" use="stat-grid">{"items":[{"label":"a","value":"1"}]}</netra-ui> <netra-ui title="3d" use="scene3d">{"asset":"falcon-9"}</netra-ui> end';
  const t = performance.now();
  for (let i = 0; i < 20; i++) await collect(createArtifactStreamResponse({ messages: [{ role: "user", content: "Explain how a spacex rocket works" }], ensureVisual: false, allowScripts: true, generateTextStream: async () => chunks(model, 16) }));
  const per = (performance.now() - t) / 20;
  assert.ok(per < 60, `${per.toFixed(1)}ms per request`);
});

test("shipped runtime sizes stay in budget", () => {
  // 242K: the procedural geometry kit (loft, lathe, sweep, extrude, OBJ, generators, splines, ropes) and "stretch" keys live in the engine
  // 280K: +36K for the exact solid kernel (BSP booleans, robust triangulation, exact SDF graphs: crisp holes and rims instead of
  // Surface Nets blobs); doc comments are now stripped from the payload, which paid back 8K of it
  assert.ok(THREE_ENGINE_SOURCE.length < 280_000, `3D engine is ${(THREE_ENGINE_SOURCE.length / 1024).toFixed(0)}KB`);
  const plain = buildSrcDoc("<p>plain</p>", { sanitizeOptions: { allowScripts: true } });
  // 19KB: the guard, the control runtime, its layout checks and its 3D tester (six angles, keyframe sampling, interactions).
  // 19.5K: +0.5K for the popover guard (tooltips and menus a page shows on hover are kept inside the frame)
  // 20K: +0.2K so the tester really changes a <select> and does not call an already chosen option dead
  // 20.6K: +0.5K so frames are sized by their content (they could grow but never shrink, leaving blank gaps) and follow width changes
  assert.ok(plain.length < 20_600, `a plain scripted doc is ${plain.length} bytes (guard + control runtime)`);
  const withScene = buildSrcDoc('<div data-nx3d="1" data-spec="{}"></div>', { sanitizeOptions: { allowScripts: true } });
  // Retain headroom for the nested-pose evaluator, analytic pipe and capped spring geometry.
  // 338K: the procedural geometry kit (loft, generators, OBJ, splines, ropes), stretch keys, live links and the review contact sheet
  // 342K: +3K for NX.geo (scales, nice ticks, smooth paths, arcs, rings) in the shared runtime; it replaces hand-written coordinate maths in every chart.
  // 346K: +2K for the kit's ratio tokens (type scale, concentric radii, fluid padding) and layout pieces (nx-tile, nx-inner, nx-bento, nx-split, nx-hero, nx-legend).
  // 354K: +8K for NX.graph (layered diagram layout from markup: crossings, groups, wrapping on phones, ER tables) and its kit styles.
  // 355.5K: +0.5K for content-sized frames (the resize bridge measures the content, not the frame, and follows width changes).
  // 396K: +38K for the exact solid kernel in the engine (see above)
  assert.ok(withScene.length < 396_000, `a 3D doc is ${(withScene.length / 1024).toFixed(0)}KB`);
});
