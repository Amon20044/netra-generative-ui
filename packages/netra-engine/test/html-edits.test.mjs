import test from "node:test";
import assert from "node:assert/strict";
import { applyHtmlEdits, locateElement, editableIds, visualEditingContext } from "../dist/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";

async function* chunks(t, n = 13) { for (let i = 0; i < t.length; i += n) yield t.slice(i, i + n); }
const collect = async (r) => { const o = []; for await (const e of readArtifactStream(r)) o.push(e); return o; };

const CARD = `<div class="nx-card" id="sales">
  <h3 id="title">Sales this month</h3>
  <div id="kpis"><div class="kpi" id="rev"><b>$1.18M</b> revenue</div><div class="kpi" id="ord"><b>11,359</b> orders</div></div>
  <ul id="list"><li>Retail</li><li>Online <ul><li>nested</li></ul></li></ul>
  <img id="logo" src="a.png">
  <script>const color = "#d97757"; document.getElementById("title").style.color = color; // <div id="fake"></div></script>
</div>`;

test("locate: finds an element by id with nesting, void tags and scripts that contain markup-like text", () => {
  const ul = locateElement(CARD, "list");
  assert.equal(CARD.slice(ul.start, ul.end), '<ul id="list"><li>Retail</li><li>Online <ul><li>nested</li></ul></li></ul>');
  const img = locateElement(CARD, "logo");
  assert.equal(CARD.slice(img.start, img.end), '<img id="logo" src="a.png">');
  const card = locateElement(CARD, "sales");
  assert.equal(card.end, CARD.length, "the outer element closes at the very end, past the script's fake markup");
  assert.equal(locateElement(CARD, "fake"), null, "markup inside a script is not an element");
  assert.equal(locateElement(CARD, "nope"), null);
  assert.equal(locateElement(CARD, 'x" onclick="'), null, "ids are plain tokens");
});

test("edits: find/replace, element ops, in order, each reported", () => {
  const r = applyHtmlEdits(CARD, [
    { find: "#d97757", replace: "#6a9bcc" },
    { op: "text", id: "title", text: "Sales <this> week" },
    { op: "inner", id: "rev", html: "<b>$252K</b> revenue" },
    { op: "remove", id: "ord" },
    { op: "insert", id: "list", where: "end", html: "<li>Marketplace</li>" },
    { op: "insert", id: "kpis", where: "before", html: '<p id="note">Live</p>' },
    { op: "attr", id: "logo", name: "alt", value: "Store logo" },
    { op: "attr", id: "logo", name: "src", value: null },
    { op: "replace", id: "note", html: '<p id="note">Live from GraphQL</p>' },
  ]);
  assert.ok(r.changed);
  assert.ok(r.report.every((x) => x.ok), JSON.stringify(r.report));
  assert.match(r.html, /const color = "#6a9bcc"/);
  assert.match(r.html, /<h3 id="title">Sales &lt;this&gt; week<\/h3>/);
  assert.match(r.html, /<div class="kpi" id="rev"><b>\$252K<\/b> revenue<\/div><\/div>/, "the order KPI is gone and revenue is refilled");
  assert.match(r.html, /<li>nested<\/li><\/ul><\/li><li>Marketplace<\/li><\/ul>/, "appended at the end of the outer list, not the nested one");
  assert.match(r.html, /<p id="note">Live from GraphQL<\/p><div id="kpis">/);
  assert.match(r.html, /<img id="logo" alt="Store logo">/);
});

test("edits: failures are exact, skipped and explained; nothing is half-applied", () => {
  const r = applyHtmlEdits(CARD, [
    { find: "Sales this monht", replace: "x" },
    { find: "kpi", replace: "x" },
    { op: "remove", id: "missing" },
    { op: "attr", id: "title", name: "onclick", value: "alert(1)" },
    { op: "explode", id: "title" },
    { find: "Sales this month", replace: "Sales today" },
  ]);
  assert.deepEqual(r.report.map((x) => x.ok), [false, false, false, false, false, true]);
  assert.match(r.report[0].message, /not in the source.*closest line/);
  assert.match(r.report[1].message, /occurs \d+ times/);
  assert.match(r.report[2].message, /no element with id="missing"/);
  assert.match(r.report[3].message, /event handlers are not allowed/);
  assert.match(r.report[4].message, /unknown op/);
  assert.match(r.html, /Sales today/);
  assert.equal(applyHtmlEdits(CARD, []).changed, false);
  assert.equal(applyHtmlEdits(CARD, { edits: [{ find: "Retail", replace: "Stores" }] }).html.includes("Stores"), true, "{ edits: [...] } is accepted");
  assert.equal(applyHtmlEdits(CARD, Array.from({ length: 60 }, () => ({ find: "zzz", replace: "y" }))).report.length, 41, "bounded");
});

test("edit context: lists ids and source, truncates big visuals", () => {
  assert.deepEqual(editableIds(CARD).slice(0, 4), ["sales", "title", "kpis", "rev"]);
  const ctx = visualEditingContext([{ id: "art-9", title: "Sales", html: CARD }, { id: "art-10", html: "x".repeat(20000) }], 8000);
  assert.match(ctx, /visual id=art-9 "Sales"/);
  assert.match(ctx, /element ids: sales, title/);
  assert.match(ctx, /source truncated/);
  assert.equal(visualEditingContext([]), "");
});

test("chat edit: the model edits a visual already on screen; it is replaced in place, no new visual", async () => {
  let seen = null;
  const reply = `Done, it now shows this week.\n\n<netra-ui edit="art-7">[{"find":"Sales this month","replace":"Sales this week"},{"op":"remove","id":"ord"}]</netra-ui>`;
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "assistant", content: '[visual id=art-7 title="Sales"]' }, { role: "user", content: "show this week and drop the orders tile" }],
    visualSources: { "art-7": { title: "Sales", html: CARD } },
    allowScripts: true, smartIntent: false, review: false, review3d: 0,
    generateTextStream: async (a) => { seen = a; return chunks(reply); },
  }));
  assert.match(seen.system, /VISUALS ALREADY IN THIS CHAT/);
  assert.match(seen.system, /visual id=art-7/);
  assert.equal(events.filter((e) => e.type === "artifact_start").length, 0, "nothing new is created");
  const rep = events.find((e) => e.type === "artifact_replace");
  assert.equal(rep.artifactId, "art-7");
  assert.equal(rep.revision, 1);
  assert.match(rep.html, /Sales this week/);
  assert.ok(!rep.html.includes('id="ord"'));
});

test("chat edit: an edit that misses is sent back with the current source, then applies on the retry", async () => {
  const calls = [];
  const first = `<netra-ui edit="art-7">[{"op":"text","id":"title","text":"Weekly sales"},{"find":"11,358","replace":"2,436"}]</netra-ui>`;
  const second = `<netra-ui edit="art-7">[{"find":"<b>11,359</b>","replace":"<b>2,436</b>"}]</netra-ui>`;
  const events = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "update the numbers" }],
    visualSources: { "art-7": { html: CARD } },
    allowScripts: true, smartIntent: false, review: false, review3d: 0,
    generateTextStream: async (a) => { calls.push(a); return chunks(calls.length === 1 ? first : second); },
  }));
  assert.equal(calls.length, 2, "one correction round");
  assert.match(calls[1].messages.at(-1).content, /did not apply/);
  assert.match(calls[1].system, /Weekly sales/, "the retry sees the source with the first edit already in it");
  const reps = events.filter((e) => e.type === "artifact_replace");
  assert.deepEqual(reps.map((r) => r.revision), [1, 2]);
  assert.match(reps[1].html, /Weekly sales/);
  assert.match(reps[1].html, /<b>2,436<\/b>/);
  assert.ok(events.some((e) => e.type === "stage" && /Correcting the edit/.test(e.label ?? "")));
});

test("chat edit: delete removes the visual; unknown ids and hostile sources are refused", async () => {
  const del = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "remove that card" }],
    visualSources: { "art-7": CARD, "../x": CARD, "big": { html: "x".repeat(70000) } },
    allowScripts: true, smartIntent: false, review: false, review3d: 0,
    generateTextStream: async (a) => { assert.ok(!/visual id=\.\.\/x/.test(a.system) && !/visual id=big/.test(a.system), "bad ids and oversized sources are dropped"); return chunks('<netra-ui edit="art-7">[{"op":"delete"}]</netra-ui>'); },
  }));
  assert.equal(del.find((e) => e.type === "artifact_remove")?.artifactId, "art-7");
  // a script injected through an edit is still sanitised like any visual (no event handlers survive)
  const xss = await collect(createArtifactStreamResponse({
    messages: [{ role: "user", content: "add a button" }],
    visualSources: { "art-7": CARD },
    allowScripts: true, smartIntent: false, review: false, review3d: 0,
    generateTextStream: async () => chunks('<netra-ui edit="art-7">[{"op":"insert","id":"title","where":"after","html":"<img src=x onerror=alert(1)><button id=\\"b\\">Go</button>"}]</netra-ui>'),
  }));
  const rep = xss.find((e) => e.type === "artifact_replace");
  assert.ok(rep && /id="b"/.test(rep.html) && !/onerror/i.test(rep.html));
});

test("review: edits are recognised however they are wrapped; a JSON or prose 'rewrite' never replaces the visual", async () => {
  const { createReviewResponse } = await import("../dist/server/index.js");
  const { extractEdits, isPlausibleRewrite } = await import("../dist/index.js");
  const html = `<div class="nx-card" id="bs"><style>.nx-badge{font-size:14px}</style><h3 id="t">Bubble sort</h3><div id="cells"><span>5</span><span>1</span></div><button id="play">Play</button><p>Compare neighbours.</p><ul><li>a</li><li>b</li></ul><script>document.getElementById("play").onclick=()=>{}</script></div>`;
  // the exact reply that broke a visual in production: a ```json fence holding {"edits":[...]}
  const fenced = '```json\n{ "edits": [ { "find": ".nx-badge{font-size:14px}", "replace": ".nx-badge{font-size:15px}" } ] }\n```';
  assert.deepEqual(extractEdits(fenced), [{ find: ".nx-badge{font-size:14px}", replace: ".nx-badge{font-size:15px}" }]);
  assert.ok(extractEdits('<edits>[{"op":"text","id":"t","text":"x"}]</edits>'));
  assert.ok(extractEdits('[{"find":"a","replace":"b"}]'));
  assert.equal(extractEdits("<div>a visual</div>"), null);
  const review = async (reply) => (await createReviewResponse({ html, issues: [{ rule: "tiny-text", severity: "warn", message: "small" }], iteration: 1 }, { generateText: async () => reply, sanitize: { allowScripts: true, allowStyleTags: true, allowInlineStyles: true } })).json();
  const a = await review(fenced);
  assert.equal(a.changed, true);
  assert.match(a.html, /font-size:15px/);
  assert.match(a.html, /id="cells"/, "the visual is intact, only the edit applied");
  for (const junk of ['{ "edits": "oops" }', "Here is what I changed: I increased the font size.", "```\nsome code\n```", "<p>ok</p>"]) {
    const r = await review(junk);
    assert.equal(r.changed, false, `refused: ${junk.slice(0, 30)}`);
  }
  assert.equal(isPlausibleRewrite(html, html.replace("5", "6")), true);
  assert.equal(isPlausibleRewrite(html, '{"edits":[]}'), false);
});

test("review loop: errors are repaired past maxIterations (up to the hard cap); implausible rewrites are never accepted", async () => {
  const { runReviewLoop, MAX_REPAIR_ROUNDS } = await import("../dist/client/index.js");
  const base = `<div class="nx-card"><h3>T</h3><div id="a"></div><button>Go</button><p>x</p><ul><li>1</li><li>2</li></ul></div>`;
  let n = 0;
  // still throwing after the normal rounds: keeps going, and the 5th repair fixes it
  const r = await runReviewLoop(base, {
    probe: async (h) => ({ issues: /fixed-5/.test(h) ? [] : [{ rule: "runtime-error", severity: "error", message: "x is null" }], metrics: {} }),
    repair: async ({ html }) => { n++; return { html: `${html.replace(/<!--fixed-\d+-->/, "")}<!--fixed-${n}-->` }; },
  }, { maxIterations: 2 });
  assert.equal(r.state, "improved");
  assert.equal(n, 5, "beyond the 2 configured rounds because an error remained");
  assert.match(r.html, /fixed-5/);
  // a reviewer that keeps returning JSON: the original is kept, the loop stops after two misses
  let calls = 0;
  const j = await runReviewLoop(base, { probe: async () => ({ issues: [{ rule: "runtime-error", severity: "error", message: "boom" }], metrics: {} }), repair: async () => { calls++; return { html: '{"edits":[{"find":"a","replace":"b"}]}' }; } }, { maxIterations: 3 });
  assert.equal(j.html, base);
  assert.equal(calls, 2);
  assert.ok(MAX_REPAIR_ROUNDS >= 10);
});
