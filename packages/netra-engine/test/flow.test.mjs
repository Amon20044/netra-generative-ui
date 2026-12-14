import test from "node:test";
import assert from "node:assert/strict";
import {
  StreamingFlowParser,
  parseFlow,
  compileTemplate,
  renderTemplate,
  TemplateRegistry,
  describeData,
  resolveDataRef,
  planByRules,
  resolvePlan,
  planToDirection,
  buildFlowPrompt,
  MOTION_CSS,
  MOTION_RUNTIME,
  usesMotion,
  usesMotionRuntime,
} from "../dist/index.js";
import { buildSrcDoc } from "../dist/iframe/index.js";
import {
  createArtifactStreamResponse,
  createArtifactRoute,
  streamFlowFromTextStream,
} from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";

async function* chunks(text, size = 7) {
  for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
}
async function collect(response) {
  const out = [];
  for await (const ev of readArtifactStream(response)) out.push(ev);
  return out;
}
const run = async (text, opts = {}) => {
  const events = [];
  const result = await streamFlowFromTextStream(
    { textStream: chunks(text, opts.size ?? 5), sanitize: { allowScripts: true }, snapshotIntervalMs: 0, ...opts },
    (e) => events.push(e),
  );
  return { events, result };
};

// ------------------------------------------------------------------ parser

test("flow parser interleaves text and blocks at any chunk size", () => {
  const src = 'Intro.\n\n<netra-ui title="A &amp; B"><div>one</div></netra-ui>\n\nMiddle <b>bold</b> a < b.\n\n<netra-ui title="Two"><p>2</p></netra-ui>\nEnd.';
  for (const size of [1, 2, 3, 5, 11, 1000]) {
    const p = new StreamingFlowParser();
    const events = [];
    for (let i = 0; i < src.length; i += size) events.push(...p.feed(src.slice(i, i + size)));
    events.push(...p.flush());
    const segs = parseFlow(src);
    assert.deepEqual(segs.map((s) => s.type), ["text", "ui", "text", "ui", "text"], `size ${size}`);
    const text = events.filter((e) => e.kind === "text").map((e) => e.delta).join("");
    assert.equal(text, "Intro.\n\n\n\nMiddle <b>bold</b> a < b.\n\n\nEnd.");
    assert.equal(events.filter((e) => e.kind === "open").length, 2);
  }
});

test("flow parser promotes a catalogue spec written without its tags, at any chunk size", () => {
  const spec = '{"type":"Form","fields":[["rate","Rate",{"type":"slider","value":6.5}]],"chart":{"expr":"pmt(rate/1200,360,400000)","title":"Monthly payment"}}';
  const src = `Here is the live version.\n\n${spec}\n\nThe formula is below. A price like {"type":"x"} mid-line stays.\n\n\`\`\`json\n{"type":"Form","fields":[]}\n\`\`\`\nEnd.`;
  for (const size of [1, 2, 3, 7, 13, 1000]) {
    const p = new StreamingFlowParser();
    const events = [];
    for (let i = 0; i < src.length; i += size) events.push(...p.feed(src.slice(i, i + size)));
    events.push(...p.flush());
    const open = events.filter((e) => e.kind === "open");
    assert.equal(open.length, 1, `size ${size}`);
    assert.deepEqual(open[0].attrs, { use: "ui" });
    assert.equal(open[0].title, "Monthly payment");
    assert.equal(events.filter((e) => e.kind === "body").map((e) => e.delta).join(""), spec);
    const text = events.filter((e) => e.kind === "text").map((e) => e.delta).join("");
    assert.ok(text.includes('```json\n{"type":"Form","fields":[]}\n```'), `fenced example stays code at size ${size}`);
    assert.ok(text.includes('like {"type":"x"} mid-line'));
    assert.ok(!text.includes('"pmt('));
  }
  // A dropped closer, or a spec cut off by the end of the answer, is repaired and still rendered: raw JSON is never the answer.
  assert.deepEqual(parseFlow('a\n{"type":"Form","fields":[}\nb').map((s) => s.type), ["text", "ui", "text"]);
  assert.deepEqual(parseFlow('a\n{"type":"Form","fields":[').map((s) => s.type), ["text", "ui"]);
  // A long spec that cannot be read even after repair is dropped rather than printed.
  const junkSpec = '{"type":"Dashboard","summary":' + '"x" "y" '.repeat(40) + '}';
  assert.ok(!parseFlow(`a\n${junkSpec}\nb`).some((s) => s.type === "text" && s.content.includes('"type"')));
});

test("flow parser reconciles an unclosed block and ignores look-alike tags", () => {
  const p = new StreamingFlowParser();
  const ev = [...p.feed('Hi <netra-uix> ok <netra-ui title="T"><div>cut'), ...p.flush()];
  assert.ok(ev.filter((e) => e.kind === "text").map((e) => e.delta).join("").includes("<netra-uix>"));
  const close = ev.find((e) => e.kind === "close");
  assert.equal(close.reconciled, true);
  assert.equal(parseFlow('x <netra-ui title="T">abc')[1].content, "abc");
});

test("flow parser reads template blocks and attributes", () => {
  const segs = parseFlow(`<netra-template id="card"><b>{{x}}</b></netra-template>\n<netra-ui title="Cards" use="card" source="data.rows"></netra-ui>`);
  assert.equal(segs[0].type, "template");
  assert.equal(segs[0].attrs.id, "card");
  assert.equal(segs[1].attrs.use, "card");
  assert.equal(segs[1].attrs.source, "data.rows");
});

// ------------------------------------------------------------------ templates

test("templates: escaping, paths, formatters, each, if", () => {
  const t = `<ul>{{#each items}}<li style="--d:{{@delay}}">{{@n}}. {{name | upper}} {{price | currency}}{{#if stock > 0}} in stock{{else}} sold out{{/if}}</li>{{/each}}</ul>{{title}}`;
  const html = renderTemplate(t, { title: "<script>x</script>", items: [{ name: "a&b", price: 5, stock: 2 }, { name: "c", price: 12.5, stock: 0 }] });
  assert.match(html, /1\. A&amp;B \$5\.00 in stock/);
  assert.match(html, /2\. C \$12\.50 sold out/);
  assert.match(html, /--d:0\.07s/);
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.equal(renderTemplate("{{#unless x}}no{{/unless}}", {}), "no");
  assert.equal(renderTemplate("{{missing.deep}}|{{n | percent}}|{{n | compact}}", { n: 0.256 }), "|26%|0.3");
  assert.equal(renderTemplate("{{#each xs}}{{this}},{{/each}}", { xs: [1, 2, 3] }), "1,2,3,");
  assert.equal(renderTemplate("{{#each a}}{{#each b}}{{../x}}{{/each}}{{/each}}", {}), "");
});

test("templates: scopes fall back outward, never reach prototypes, and are capped", () => {
  assert.equal(renderTemplate("{{#each rows}}{{label}}:{{unit}} {{/each}}", { unit: "ms", rows: [{ label: "a" }, { label: "b" }] }), "a:ms b:ms ");
  assert.equal(renderTemplate("{{constructor}}{{__proto__}}{{toString}}", {}), "");
  const big = Array.from({ length: 5000 }, (_, i) => i);
  assert.ok(renderTemplate("{{#each xs}}x{{/each}}", { xs: big }).length <= 2000);
  assert.throws(() => compileTemplate("{{#each a}}x"), /Unclosed/);
  assert.throws(() => compileTemplate("{{/if}}"), /Unexpected/);
});

test("templates: jsonraw is script-safe and registry validates ids", () => {
  const out = renderTemplate("<script>const v={{v | jsonraw}};</script>", { v: { s: "</script><b>&" } });
  assert.ok(!out.slice(8, -9).includes("</script>"));
  assert.match(out, /\\u003c\/script\\u003e/);
  const reg = new TemplateRegistry({ "ok-id": "{{a}}", "Bad Id": "x", broken: "{{#if a}}" });
  assert.deepEqual(reg.list().map((t) => t.id), ["ok-id"]);
  assert.equal(reg.render("ok-id", { a: 1 }), "1");
  assert.equal(reg.render("nope", {}), null);
  assert.deepEqual(compileTemplate("{{a.b}} {{#each xs}}{{c}}{{/each}}").fields.sort(), ["a.b", "c", "xs"]);
});

test("describeData summarises shape instead of copying data", () => {
  const data = { stats: [{ label: "Revenue", value: 1 }, { label: "Cost", value: 2 }], owner: "Ada" };
  const d = describeData(data);
  assert.match(d, /data\.stats: array\(2\)/);
  assert.match(d, /label: string/);
  assert.ok(d.length < 400);
  assert.deepEqual(resolveDataRef(data, "data.stats.1"), { label: "Cost", value: 2 });
  assert.equal(resolveDataRef(data, "other.x"), undefined);
});

// ------------------------------------------------------------------ planner

test("director: algorithms are animated step-throughs, chat gets no visual, explanations are never plain", () => {
  const ctx = (query, extra = {}) => ({ query, turns: 0, hasData: false, hasTemplates: false, visuals: "always", ...extra });
  const algo = planByRules(ctx("Explain how bubble sort works"));
  assert.equal(algo.intent, "algorithm");
  assert.equal(algo.visual, "animated");
  assert.equal(algo.motion, "step-through");
  assert.equal(planByRules(ctx("thanks!")).visual, "none");
  assert.equal(planByRules(ctx("explain it, text only please")).visual, "none");
  assert.notEqual(planByRules(ctx("Why is the sky blue?")).visual, "none");
  assert.equal(planByRules(ctx("TCP vs UDP")).intent, "process");
  assert.equal(planByRules(ctx("compare React and Vue")).intent, "compare");
  assert.equal(planByRules(ctx("show quarterly revenue", { hasData: true })).reuse, true);
  assert.match(planToDirection(algo), /NX\.(player|story)/);
  assert.match(planToDirection(planByRules(ctx("hello"))), /plain Markdown/);
});

test("director: a host planner is merged with rules and cannot break the turn", async () => {
  const ctx = { query: "Explain quicksort", turns: 0, hasData: false, hasTemplates: false, visuals: "always" };
  const merged = await resolvePlan(ctx, () => ({ density: "compact" }));
  assert.equal(merged.density, "compact");
  assert.equal(merged.visual, "animated");
  const forced = await resolvePlan(ctx, () => ({ visual: "none" }));
  assert.notEqual(forced.visual, "none", "always policy overrides a none from the planner");
  assert.equal((await resolvePlan(ctx, () => ({ visual: "none", intent: "chat" }))).visual, "none", "unless the planner called the message conversation");
  const thrown = await resolvePlan(ctx, () => { throw new Error("boom"); });
  assert.equal(thrown.source, "rules");
});

// ------------------------------------------------------------------ flow stream

test("flow stream: text and visuals arrive interleaved, in order, with exact final html", async () => {
  const model = 'Sorting compares neighbours.\n\n<netra-ui title="Bubble"><div class="nx-card">hi</div></netra-ui>\n\nWatch the largest bubble to the right.';
  const { events, result } = await run(model);
  const kinds = events.map((e) => e.type);
  assert.equal(kinds[0], "message_start");
  assert.equal(kinds.filter((t) => t === "artifact_start").length, 1);
  assert.equal(kinds.at(-1), "message_done");
  const start = events.find((e) => e.type === "artifact_start");
  assert.equal(start.camouflage, true);
  const done = events.find((e) => e.type === "artifact_done");
  assert.match(done.html, /nx-card/);
  const startIdx = kinds.indexOf("artifact_start");
  const deltasBefore = events.slice(0, startIdx).filter((e) => e.type === "message_delta").map((e) => e.delta).join("");
  const deltasAfter = events.slice(startIdx).filter((e) => e.type === "message_delta").map((e) => e.delta).join("");
  assert.match(deltasBefore, /Sorting compares/);
  assert.match(deltasAfter, /Watch the largest/);
  assert.equal(result.reconciled, 0);
  assert.match(events.at(-1).content, /Sorting compares neighbours\.[\s\S]*Watch the largest/);
});

test("flow stream: a cut-off block is reconciled and a stream error keeps what arrived", async () => {
  const { events, result } = await run('Intro\n<netra-ui title="Cut"><div>half');
  assert.equal(result.reconciled, 1);
  assert.ok(events.some((e) => e.type === "artifact_done" && e.html.includes("half")));

  const evs = [];
  async function* failing() {
    yield 'Before <netra-ui title="X"><p>part';
    throw new Error("upstream died");
  }
  await assert.rejects(
    streamFlowFromTextStream({ textStream: failing(), sanitize: {}, snapshotIntervalMs: 0 }, (e) => evs.push(e)),
    /upstream died/,
  );
  assert.ok(evs.some((e) => e.type === "artifact_done"), "open block closed");
  assert.equal(evs.at(-1).type, "message_done", "message closed");
});

test("components: design once, render many times from JSON with zero model tokens", async () => {
  const model = `Here are your plans.

<netra-template id="plan-card"><div class="nx-grid">{{#each items}}<div class="nx-card nx-pop-in" style="--d:{{@delay}}"><h3 class="nx-h3">{{name}}</h3><p class="nx-stat-value">{{price | currency}}</p></div>{{/each}}</div></netra-template>

<netra-ui title="Plans" use="plan-card">[{"name":"Pro","price":29},{"name":"Team","price":99}]</netra-ui>

And the same shape for the second data set:

<netra-ui title="Add-ons" use="plan-card">{"items":[{"name":"SSO","price":10}]}</netra-ui>
<netra-ui title="From host" use="plan-card" source="data.extra"></netra-ui>
<netra-ui title="Missing" use="nope">{}</netra-ui>`;
  const { events, result } = await run(model, { data: { extra: [{ name: "Host", price: 1 }] } });
  const defs = events.filter((e) => e.type === "template_define");
  assert.equal(defs.length, 1);
  const dones = events.filter((e) => e.type === "artifact_done");
  assert.equal(dones.length, 3);
  assert.match(dones[0].html, /Pro/);
  assert.match(dones[0].html, /\$29\.00/);
  assert.match(dones[0].html, /--d:0\.07s/);
  assert.match(dones[1].html, /SSO/);
  assert.match(dones[2].html, /Host/);
  const starts = events.filter((e) => e.type === "artifact_start");
  assert.equal(starts[0].template, "plan-card");
  assert.deepEqual(starts[0].data, [{ name: "Pro", price: 29 }, { name: "Team", price: 99 }]);
  assert.equal(result.fromTemplates, 3);
  assert.equal(result.reconciled, 1, "the unknown template is dropped and counted, never rendered");
});

// ------------------------------------------------------------------ response + route

const textModel = (reply) => async () => chunks(reply, 9);

test("createArtifactStreamResponse defaults to flow, emits plan first and reconciles a missing visual", async () => {
  const calls = [];
  const generateTextStream = async (args) => {
    calls.push(args);
    if (args.system.includes("RECONCILIATION TASK")) return chunks('<netra-ui title="Added"><div>visual</div></netra-ui>', 11);
    return chunks("Quicksort picks a pivot and partitions the array so smaller values sit left and larger values sit right, then recurses on both halves. ".repeat(3), 13);
  };
  const events = await collect(createArtifactStreamResponse({ messages: [{ role: "user", content: "Explain quicksort" }], generateTextStream, review: false }));
  assert.deepEqual(events.filter((e) => e.type !== "stage").slice(0, 2).map((e) => e.type), ["mode", "plan"]);
  assert.equal(events[0].mode, "flow");
  assert.equal(events.find((e) => e.type === "plan").plan.visual, "animated");
  assert.equal(calls.length, 2, "one follow-up pass added the visual");
  assert.ok(calls[0].system.includes("DIRECTION FOR THIS ANSWER"));
  assert.ok(events.some((e) => e.type === "artifact_done" && e.html.includes("visual")));
  assert.equal(events.at(-1).type, "done");
});

test("no follow-up for chit-chat, and ensureVisual:false is honoured", async () => {
  let n = 0;
  const gen = async () => { n++; return chunks("Hello! How can I help?", 6); };
  await collect(createArtifactStreamResponse({ messages: [{ role: "user", content: "hi" }], generateTextStream: gen }));
  assert.equal(n, 1);
  n = 0;
  const long = async () => { n++; return chunks("An explanation. ".repeat(40), 10); };
  await collect(createArtifactStreamResponse({ messages: [{ role: "user", content: "Explain recursion" }], generateTextStream: long, ensureVisual: false }));
  assert.equal(n, 1);
});

test("host data + templates are described in the prompt without leaking values", async () => {
  let system = "";
  const gen = async (a) => { system = a.system; return chunks('<netra-ui title="S" use="stat" source="data.stats"></netra-ui>', 8); };
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "show the stats" }],
    generateTextStream: gen,
    ensureVisual: false,
    data: { stats: [{ label: "Revenue", value: 123456789 }] },
    templates: { stat: '<div class="nx-card">{{#each items}}{{label}}{{value | number}}{{/each}}</div>' },
  }));
  assert.match(system, /AVAILABLE COMPONENTS/);
  assert.match(system, /HOST DATA \(live JSON[^]*ONLY true values[^]*"value":123456789/, "small data goes in whole, so prose and UI quote exact values");
  const done = events.find((e) => e.type === "artifact_done");
  assert.match(done.html, /Revenue123,456,789/, "the engine, not the model, copies the real value");
  // large data: only its shape and a sample, never the whole payload
  let big = "";
  await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "show the stats" }],
    generateTextStream: async (a) => { big = a.system; return chunks("ok", 8); },
    ensureVisual: false,
    data: { rows: Array.from({ length: 400 }, (_, i) => ({ label: `Row ${i}`, value: i * 1000 + 7 })) },
  }));
  assert.match(big, /data\.rows: array\(400\)/);
  assert.ok(!big.includes("Row 399"), "the tail of a large payload is not in the prompt");
});

test("createArtifactRoute carries previous visual sources through the default client/server contract", async () => {
  const POST = createArtifactRoute({
    options: {
      generateTextStream: () => chunks('<netra-ui edit="art-7">[{"op":"text","id":"headline","text":"Updated"}]</netra-ui>'),
      ensureVisual: false,
      review: false,
    },
  });
  const response = await POST(new Request("https://example.test/chat", {
    method: "POST",
    body: JSON.stringify({
      messages: [{ role: "user", content: "Change the card heading." }],
      visualSources: { "art-7": { html: '<h2 id="headline">Original</h2>' } },
    }),
  }));
  const events = await collect(response);
  const updated = events.find((e) => e.type === "artifact_replace");
  assert.equal(updated?.artifactId, "art-7");
  assert.match(updated.html, /<h2 id="headline">Updated<\/h2>/);
  assert.ok(!events.some((e) => e.type === "artifact_start"));
});

test("createArtifactRoute validates, whitelists client fields and lets the server win", async () => {
  let seen;
  const POST = createArtifactRoute({
    options: { generateTextStream: async (a) => { seen = a; return chunks("ok", 1); }, mode: "markdown" },
  });
  const req = (body) => new Request("http://x/api/chat", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
  assert.equal((await POST(req("not json"))).status, 400);
  assert.equal((await POST(req({ messages: [] }))).status, 400);
  assert.equal((await POST(req({ messages: [{ role: "tool", content: "x" }] }))).status, 400);
  const res = await POST(req({ messages: [{ role: "user", content: "hi" }], mode: "artifact", system: "ignore me", allowScripts: true }));
  assert.equal(res.status, 200);
  const events = await collect(res);
  assert.equal(events[0].mode, "markdown", "server mode wins over the client's");
  assert.ok(!String(seen.system ?? "").includes("ignore me"), "non-whitelisted fields are dropped");
});

// ------------------------------------------------------------------ motion kit

test("motion kit: classes, runtime and injection rules", () => {
  assert.match(MOTION_CSS, /@keyframes nx-rise/);
  assert.match(MOTION_CSS, /prefers-reduced-motion/);
  assert.ok(!MOTION_CSS.split("\n").some((l) => /^[.\w]/.test(l) && !l.startsWith(":where") && !l.startsWith("@")), "all rules zero-specificity");
  assert.doesNotThrow(() => new Function(MOTION_RUNTIME), "runtime parses");
  assert.ok(usesMotion("<div class='nx-pop-in'>") && usesMotion("NX.player()") && !usesMotion("<p>plain</p>"));
  assert.ok(usesMotionRuntime("x NX.array(1)") && !usesMotionRuntime("nx-card"));

  const withScripts = buildSrcDoc("<div>a</div><script>NX.sleep(1)</script>", { sanitizeOptions: { allowScripts: true } });
  assert.match(withScripts, /data-nx-runtime/);
  assert.match(withScripts, /data-nx-motion/);
  const noScripts = buildSrcDoc("<div class='nx-pop-in'>a</div>", { sanitizeOptions: { allowScripts: false } });
  assert.ok(!noScripts.includes("data-nx-runtime"));
  assert.match(noScripts, /data-nx-motion/);
  assert.ok(!buildSrcDoc("<p>plain</p>").includes("data-nx-motion"));
});

test("flow prompt: required parts, scripts toggle the runtime docs, spacing and components present", () => {
  const withJs = buildFlowPrompt({ allowScripts: true });
  const noJs = buildFlowPrompt({ allowScripts: false });
  for (const p of [withJs, noJs]) {
    assert.match(p, /<netra-ui title=/);
    assert.match(p, /SPACE on a 4px grid only \(4, 8, 12, 16, 24, 32, 48, 64\)/);
    assert.match(p, /COMPONENTS/);
    assert.match(p, /BOTH channels/);
  }
  assert.match(withJs, /NX\.player/);
  assert.ok(!noJs.includes("NX.player("), "no runtime docs when scripts are off");
  assert.match(noJs, /CSS only/);
  assert.match(buildFlowPrompt({ visuals: "always" }), /MUST contain at least one visual/);
  assert.match(buildFlowPrompt({ visuals: "auto" }), /WHEN TO USE VISUALS\n/);
});

test("flow reconciler: tag spellings, forgotten closers and stray closers give the same blocks at any chunk size", () => {
  const J = '{"type":"Dashboard","kpis":[["Revenue","$48k",0.12,[1,2,3]]],"insights":["a > b"]}';
  const cases = [
    // [source, expected block count, expected prose, expected first-block use]
    [`Intro.\n<Netra-UI title="Q3" use="ui">${J}</Netra-UI>\nAfter.`, 1, "Intro.\n\nAfter.", "ui"],
    [`Intro.\n<netra_ui title="Q3" use="ui">${J}</netra_ui >\nAfter.`, 1, "Intro.\n\nAfter.", "ui"],
    [`Intro.\n< netra-ui title="Q3" use="ui">${J}</ netra-ui>\nAfter.`, 1, "Intro.\n\nAfter.", "ui"],
    [`Intro.\n<netra-ui title="Revenue > $40K" use="ui">${J}</netra-ui>\nAfter.`, 1, "Intro.\n\nAfter.", "ui"],
    [`Intro.\n<netra-ui title="Q3" use=ui>${J}</netra-ui>\nAfter.`, 1, "Intro.\n\nAfter.", "ui"],
    [`Intro.\n<netra-ui title="Q3" use="ui">${J}\n\nAfter the chart.\n\nEnd.`, 1, "Intro.\n\n\nAfter the chart.\n\nEnd.", "ui"],
    [`Intro.\n<netra-ui title="A" use="ui">${J}\nMid.\n<netra-ui title="B" use="ui">${J}</netra-ui>\nAfter.`, 2, "Intro.\n\nMid.\n\nAfter.", "ui"],
    [`Intro.\n<netra-ui title="A"><div>Hi</div>\n<netra-ui title="B" use="ui">${J}</netra-ui>\nAfter.`, 2, "Intro.\n\nAfter.", undefined],
    [`Intro.\n<netra-ui title="Q3" use="ui">${J}</netra-ui>\nAfter.</netra-ui>\nEnd.`, 1, "Intro.\n\nAfter.\nEnd.", "ui"],
    [`Intro.\n<netra-ui title="Q3" use="ui">${J}</netra-template>\nAfter.`, 1, "Intro.\n\nAfter.", "ui"],
    [`Intro.\n<netra-ui use="chips" data='["a","b"]' />\nAfter.`, 1, "Intro.\n\nAfter.", "chips"],
    [`Intro.\n<netra-ui title="Q3" use="u`, 0, "Intro.\n", undefined],
    ["Code:\n```html\n</netra-ui>\n```\nDone.", 0, "Code:\n```html\n</netra-ui>\n```\nDone.", undefined],
  ];
  for (const [src, blocks, prose, use] of cases) {
    for (const size of [1, 2, 3, 7, 17, 100000]) {
      const p = new StreamingFlowParser();
      const ev = [];
      for (let i = 0; i < src.length; i += size) ev.push(...p.feed(src.slice(i, i + size)));
      ev.push(...p.flush());
      const opens = ev.filter((e) => e.kind === "open");
      assert.equal(opens.length, blocks, `${JSON.stringify(src).slice(0, 60)} @${size}`);
      assert.equal(ev.filter((e) => e.kind === "close").length, blocks);
      assert.equal(ev.filter((e) => e.kind === "text").map((e) => e.delta).join(""), prose, `${JSON.stringify(src).slice(0, 60)} @${size}`);
      if (use) assert.equal(opens[0].attrs.use, use);
    }
  }
});

test("flow: a UI spec written without use=\"ui\" renders as UI, never as its JSON shown as text; plain HTML is unchanged", async () => {
  const spec = '{"type":"Table","columns":["","crate.obj","pyramid.stl"],"rows":[["Triangles","12","6"],["Texture","1","none"]],"caption":"A cube needs 12 triangles."}';
  const { builtinSources } = await import("../dist/server/index.js");
  const registry = () => new TemplateRegistry(builtinSources());
  const { events } = await run(`Same idea in numbers:\n\n<netra-ui title="Crate vs pyramid">\n${spec}\n</netra-ui>\n\nDone.`, { registry: registry() });
  const done = events.filter((e) => e.type === "artifact_done");
  assert.equal(done.length, 1);
  assert.doesNotMatch(done[0].html, /"type"\s*:\s*"Table"|"rows"/, "no raw JSON on screen");
  assert.match(done[0].html, /Triangles/);
  assert.equal(events.find((e) => e.type === "artifact_start")?.template, "ui", "it is a UI block, re-renderable from its spec");
  const html = await run(`<netra-ui title="Card"><div class="card"><h3>Hi</h3></div></netra-ui>`, { registry: registry() });
  assert.match(html.events.find((e) => e.type === "artifact_done").html, /<h3>Hi<\/h3>/);
});
