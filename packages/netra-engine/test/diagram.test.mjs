import test from "node:test";
import assert from "node:assert/strict";
import { protectDiagramSource, usesDiagram, buildDiagramHead, MERMAID_VERSION, sanitizeHtml, runPipeline, topicOf, planByRules, buildFlowPrompt } from "../dist/index.js";
import { prefetchStages } from "../dist/pipeline/run.js";
import { buildSrcDoc } from "../dist/iframe/iframeSrcDoc.js";

const CLASS = `<pre class="nx-diagram" data-title="Pay">
classDiagram
  class PaymentMethod {
    <<interface>>
  }
  PaymentMethod <|.. Card
  A & B --> C
</pre>`;

test("diagram source survives the sanitizer: < and > stay text, not tags", () => {
  assert.ok(usesDiagram(CLASS));
  const out = sanitizeHtml(CLASS, { allowScripts: true }).html;
  assert.match(out, /&lt;&lt;interface&gt;&gt;/);
  assert.match(out, /&lt;\|\.\. Card/);
  assert.match(out, /A &amp; B --&gt; C/);
  assert.equal(protectDiagramSource(protectDiagramSource(CLASS)), protectDiagramSource(CLASS), "idempotent");
});

test("a diagram still streaming (no closing tag) is escaped too", () => {
  const partial = `<p>x</p><pre class="nx-diagram">sequenceDiagram\n  A->>B: <hi>`;
  assert.match(protectDiagramSource(partial), /A-&gt;&gt;B: &lt;hi&gt;$/);
  assert.match(protectDiagramSource(partial), /^<p>x<\/p>/);
});

test("the frame loads Mermaid (pinned, trusted CDN) only when a diagram is present and scripts are on", () => {
  const withScripts = buildSrcDoc(CLASS, { sanitizeOptions: { allowScripts: true } });
  assert.ok(withScripts.includes(JSON.stringify(MERMAID_VERSION)) && withScripts.includes("/dist/mermaid.esm.min.mjs") && withScripts.includes('"https://cdn.jsdelivr.net/npm"'));
  assert.ok(withScripts.includes('type="module" data-nx-diagram'));
  const noScripts = buildSrcDoc(CLASS, { sanitizeOptions: { allowScripts: false } });
  assert.ok(!noScripts.includes("data-nx-diagram>") && noScripts.includes("data-nx-diagram-css"), "styles only without scripts");
  assert.ok(!buildSrcDoc("<div class='nx-card'>hi</div>", { sanitizeOptions: { allowScripts: true } }).includes("mermaid@"));
  assert.ok(!/`/.test(buildDiagramHead().replace(/\\x60/g, "")), "runtime has no template backticks");
});

test("the writer is taught Mermaid diagrams", () => {
  const p = buildFlowPrompt({ allowScripts: true });
  assert.match(p, /class="nx-diagram"/);
  assert.match(p, /erDiagram/);
});

const plan = (q) => planByRules({ query: q, history: [], turns: 0, hasData: false, hasTemplates: false, hasSearch: true, visuals: "always", capabilities: { scene3d: true, quiz: true, narrate: true, followUps: true } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("a concurrent stage runs beside the next one, and its context is still merged in stage order", async () => {
  const order = [];
  const slow = { id: "design", label: "d", concurrent: true, run: async () => { order.push("design:start"); await sleep(80); order.push("design:end"); return { context: "DESIGN" }; } };
  const next = { id: "research", label: "r", run: async () => { order.push("research:start"); await sleep(80); order.push("research:end"); return { context: "FACTS", trust: "evidence" }; } };
  const t0 = Date.now();
  const out = await runPipeline([slow, next], { query: "q", messages: [], plan: plan("Explain TCP") }, () => {});
  assert.ok(Date.now() - t0 < 150, `ran side by side (${Date.now() - t0}ms)`);
  assert.deepEqual(order.slice(0, 2), ["design:start", "research:start"]);
  assert.equal(out.context, "DESIGN");
  assert.equal(out.evidence, "FACTS");
});

test("a speculative stage is prefetched even when the rule plan skips it, and aborted when the final plan does not use it", async () => {
  let aborted = false, started = false;
  const stage = { id: "research", label: "r", speculative: true, when: (c) => c.plan.features.research, prefetchKey: () => "k",
    run: (ctx) => new Promise((resolve) => { started = true; ctx.signal.addEventListener("abort", () => { aborted = true; resolve({}); }); }) };
  const rules = plan("hi there");
  const pre = prefetchStages([stage], { query: "hi there", messages: [], plan: { ...rules, features: { ...rules.features, research: false } } });
  await sleep(5);
  assert.ok(started && pre.has("research"));
  await runPipeline([stage], { query: "hi there", messages: [], plan: { ...rules, features: { ...rules.features, research: false } }, prefetched: pre }, () => {});
  assert.ok(aborted, "unused prefetch is stopped");
});

test("research topics drop command verbs (Compare, Plot, Summarise)", () => {
  assert.equal(topicOf("Compare the population growth of India, China and USA from 1960 to 2020 with a chart").startsWith("Compare"), false);
  assert.ok(!/^Plot\b/.test(topicOf("Plot the GDP of Japan since 1990")));
  assert.match(topicOf("Periodic table trends"), /Periodic table/);
});

test("a diagram written straight into the prose becomes its own visual block, even when split across chunks", async () => {
  const { StreamingFlowParser } = await import("../dist/artifacts/flowParser.js");
  const text = 'Intro.\n\n<pre class="nx-diagram" data-title="Login">\nsequenceDiagram\n  A->>B: hi\n</pre>\n\nAfter. <pre>code</pre>';
  for (const size of [1, 3, 7, 1000]) {
    const p = new StreamingFlowParser(); const ev = [];
    for (let i = 0; i < text.length; i += size) ev.push(...p.feed(text.slice(i, i + size)));
    ev.push(...p.flush());
    const open = ev.find((e) => e.kind === "open");
    assert.equal(open?.title, "Login", `chunk ${size}`);
    const body = ev.filter((e) => e.kind === "body").map((e) => e.delta).join("");
    assert.ok(body.startsWith('<pre class="nx-diagram"') && body.endsWith("</pre>"), body);
    const prose = ev.filter((e) => e.kind === "text").map((e) => e.delta).join("");
    assert.equal(prose, "Intro.\n\n\n\nAfter. <pre>code</pre>");
  }
});

test("a named diagram request instructs the writer to draw each diagram with the engine; a generic 'diagram of the heart' does not", async () => {
  const { createDiagramStage } = await import("../dist/pipeline/diagramStage.js");
  const stage = createDiagramStage();
  const q = "Draw a UML class diagram and a sequence diagram for a ride-sharing app";
  const ctx = { query: q, messages: [], plan: plan(q), shared: {} };
  assert.ok(stage.when(ctx));
  const r = await stage.run(ctx);
  assert.equal(r.trust, "instructions");
  assert.match(r.context, /uml class diagram and sequence diagram|class diagram/);
  assert.match(r.context, /nx-diagram/);
  const heart = "Show a diagram of the human heart";
  assert.equal(stage.when({ query: heart, messages: [], plan: plan(heart), shared: {} }), false);
});

test("host-side code never builds functions from strings (Workers and strict CSPs forbid it)", async () => {
  const { readFileSync } = await import("node:fs");
  for (const f of ["dist/iframe/iframeSizing.js", "dist/client/index.js"]) {
    let src = "";
    try { src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8"); } catch { continue; }
    assert.doesNotMatch(src, /new Function\(|(^|[^\w.$])Function\(`/, f);
  }
});
