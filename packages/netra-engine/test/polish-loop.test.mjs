import test from "node:test";
import assert from "node:assert/strict";
import { runPolishLoop, lostContent, changedFacts, autoFixCss, scoreInspection, asksForCode } from "../dist/client/index.js";
import { polishOnce, judgePair, createReviewResponse } from "../dist/server/index.js";
import { applyLineActions, parseAgentReply, numbered, toLines, look } from "../dist/artifacts/index.js";
import { applyHtmlEdits, visualEditingContext } from "../dist/artifacts/htmlEdits.js";
import { CONTROL_CLASSES, PRIMITIVES_CSS } from "../dist/styles/primitives.js";
import { buildFlowPrompt, planByRules } from "../dist/index.js";
import { POLISH_SYSTEM } from "../dist/server/index.js";
import { buildSrcDoc } from "../dist/iframe/index.js";
import { DESIGN_PROBE } from "../dist/iframe/designProbe.js";

const SAN = { allowForms: true, allowScripts: true, allowInlineStyles: true, allowStyleTags: true, allowSvg: true, allowExternalFonts: false, allowVideoEmbeds: false, allowModuleImports: false };
const SHOT = "data:image/jpeg;base64,AAAA";
const html = (n, extra = "") => `<div class="card"><h3>Trip v${n}</h3><p>Covered 4,160 km so far</p><button id="go">Go</button>${extra}</div>`;
const insp = (issues = [], over = {}) => ({ issues, shots: [{ what: "as it opens", src: SHOT }], layout: "", states: 2, text: "Trip covered so far speed altitude remaining arrival departure gate 4,160 km", controls: 2, graphics: 0, ...over });
const warn = (n, rule = "cramped") => Array.from({ length: n }, (_, i) => ({ rule: `${rule}-${i}`, severity: "warn", message: `m${i}` }));
const err = { rule: "bad-value", severity: "error", message: "NaN" };
const table = (m) => async (h) => m[h] ?? null;

test("polish loop: kept only when measured no worse AND preferred blind; every pass is recorded with its reason", async () => {
  const [a, b, c] = [html(1), html(2), html(3)], shown = [];
  const replies = [{ html: b, say: "I'll fix spacing", did: ["edit 2: -1 +1"], score: 50, critic: "x" }, { html: c, say: "more" }, { done: { verdict: "ship" }, score: 95 }];
  const r = await runPolishLoop(a, { inspect: table({ [a]: insp(warn(3)), [b]: insp(warn(1)), [c]: insp(warn(1)) }), improve: async () => replies.shift(), judge: async ({ critic }) => ({ winner: critic === "x" ? "after" : "before", reason: "cleaner" }), onBetter: (v) => shown.push(v.html) });
  assert.equal(r.state, "improved");
  assert.equal(r.html, b);
  assert.deepEqual(shown, [b], "a refused candidate is never shown");
  assert.deepEqual(r.passes.map((p) => p.accepted), [true, false, false]);
  assert.match(r.passes[1].reason, /side by side, the kept version was better/);
  assert.equal(r.passes[0].issuesBefore, 3); assert.equal(r.passes[0].issuesAfter, 1);
  assert.equal(r.rating, 95);
});

test("polish loop: multi-turn: the agent gets the transcript, its working copy and the test result, and may fix forward", async () => {
  const [a, b, c] = [html(1), html(2), html(3)], seen = [];
  const replies = [{ html: b, did: ["edit 1"] }, { html: c }, { done: { verdict: "ship" } }];
  const r = await runPolishLoop(a, { inspect: table({ [a]: insp(warn(2)), [b]: insp(warn(4, "overlap")), [c]: insp([]) }), improve: async (x) => { seen.push(x); return replies.shift(); } });
  assert.equal(seen[1].html, b, "turn 2 works on the uncommitted copy");
  assert.equal(seen[1].uncommitted, true);
  assert.match(seen[1].transcript.join(" "), /NOT kept, because it measured worse .*overlap-0/);
  assert.equal(r.html, c);
  assert.match(seen[2].transcript.join(" "), /TESTED and KEPT as v2/);
  assert.equal(seen[2].uncommitted, false);
});

test("polish loop: two failed tests in a row reset the working copy; three refusals end it; the first version survives", async () => {
  const a = html(1), seen = [];
  let n = 1;
  const r = await runPolishLoop(a, { inspect: async (h) => (h === a ? insp(warn(1)) : insp(warn(5, "worse"))), improve: async (x) => { seen.push(x); return { html: html(++n) }; } }, { maxPasses: 8 });
  assert.equal(r.html, a); assert.equal(r.state, "kept"); assert.equal(seen.length, 3);
  assert.equal(seen[2].html, a, "reset to the kept version");
  assert.deepEqual(seen.map((s) => s.refused), [0, 1, 2], "the host can bring in a second opinion");
});

test("polish loop: never trades a warning for an error, and errors earn more turns", async () => {
  const [a, b] = [html(1), html(2)];
  const r = await runPolishLoop(a, { inspect: table({ [a]: insp(warn(6)), [b]: insp([err]) }), improve: async () => ({ html: b }), judge: async () => ({ winner: "after" }) });
  assert.equal(r.html, a);
  assert.match(r.passes[0].reason, /broke something/);
  let calls = 0;
  await runPolishLoop(a, { inspect: async () => insp([err]), improve: async () => { calls++; return { html: html(calls + 1) }; } }, { maxPasses: 2 });
  assert.equal(calls, 5, "errors: up to five refusals instead of stopping at the turn limit");
});

test("polish loop: facts and content cannot be traded for looks", async () => {
  const a = html(1), b = html(2).replace("4,160", "4,900");
  assert.match(changedFacts(a, b, insp()) ?? "", /4160/);
  assert.equal(changedFacts(a, html(2), insp()), null);
  assert.equal(changedFacts('<p style="width:4160px">x</p>', "<p>y</p>", insp()), null, "layout numbers are not facts");
  const r = await runPolishLoop(a, { inspect: async () => insp(warn(1)), improve: async () => ({ html: b }), judge: async () => ({ winner: "after" }) }, { maxPasses: 1 });
  assert.equal(r.html, a);
  assert.match(r.passes[0].reason, /changed figures/);
  assert.match(lostContent(insp(), insp([], { text: "Trip" })) ?? "", /words/);
  assert.match(lostContent(insp(), insp([], { controls: 0 })) ?? "", /controls/);
  assert.match(lostContent(insp([], { graphics: 2 }), insp([], { graphics: 0 })) ?? "", /drawing/);
  assert.equal(lostContent(insp([{ rule: "debug-dump", severity: "warn", message: "" }]), insp([], { text: "trip covered far speed altitude" })), null, "dropping a raw JSON dump is fine");
});

test("polish loop: without a judge only a strictly better measurement counts; a dead judge, critic or browser never throws", async () => {
  const [a, b] = [html(1), html(2)];
  assert.equal((await runPolishLoop(a, { inspect: async () => insp(warn(1)), improve: async () => ({ html: b }) }, { maxPasses: 1 })).html, a);
  assert.equal((await runPolishLoop(a, { inspect: table({ [a]: insp(warn(2)), [b]: insp(warn(1)) }), improve: async () => ({ html: b }), judge: async () => { throw new Error("down"); } }, { maxPasses: 1 })).html, b);
  assert.equal((await runPolishLoop(a, { inspect: async () => null, improve: async () => null })).state, "unchecked");
  assert.equal((await runPolishLoop(a, { inspect: async () => { throw new Error("x"); }, improve: async () => null })).state, "unchecked");
  const off = await runPolishLoop(a, { inspect: async () => insp(warn(1)), improve: async () => { throw new Error("offline"); } });
  assert.equal(off.state, "kept"); assert.match(off.passes[0].reason, /could not be reached/);
  let n = 0; const stop = await runPolishLoop(a, { inspect: async () => insp([]), improve: async () => { n++; return null; }, cancelled: () => true });
  assert.equal(n, 0); assert.equal(stop.html, a);
  n = 0; await runPolishLoop(a, { inspect: async () => insp([err]), improve: async () => { n++; return { html: b }; } }, { maxPasses: 0 });
  assert.equal(n, 0, "0 passes = no model calls");
});

test("polish loop: the free pass applies known CSS cures only when the browser agrees", async () => {
  const a = html(1), issue = { rule: "stretched-pill", severity: "warn", message: "", at: "#s", fix: ["#s", "width:fit-content"] };
  const good = await runPolishLoop(a, { inspect: async (h) => (h === a ? insp([issue]) : insp([])), improve: async () => ({ done: { verdict: "ship" } }) });
  assert.match(good.html, /<style data-nx-fix>#s\{width:fit-content!important\}<\/style>/);
  assert.equal(good.passes[0].by, "auto");
  const bad = await runPolishLoop(a, { inspect: async (h) => (h === a ? insp([issue]) : insp([issue, ...warn(2)])), improve: async () => ({ done: { verdict: "stuck" } }) });
  assert.equal(bad.html, a);
  assert.equal(autoFixCss([{ ...issue, fix: ["#s}</style><script>", "x"] }, { ...issue, fix: ["#s", "background:url(x)"] }]), "", "no injection through a selector or a declaration");
  assert.equal(scoreInspection([err, ...warn(2)]), 16);
});

test("line tools: one batch uses one numbering, refuses overlaps and stale targets, and reports every action", () => {
  const src = "<style>\n.a{color:red}\n</style>\n<div id=x>\n<b>1</b>\n</div>";
  const r = applyLineActions(src, [{ tool: "edit", from: 2, to: 2, text: ".a{color:blue}\n.b{gap:8px}" }, { tool: "insert", after: 5, text: "<i>2</i>" }, { tool: "delete", from: 5, to: 5 }, { tool: "edit", from: 2, to: 4, text: "x" }, { tool: "edit", from: 99, to: 99, text: "" }, { tool: "edit", from: 1, to: 1, text: "z", was: "not this" }]);
  assert.equal(r.html, "<style>\n.a{color:blue}\n.b{gap:8px}\n</style>\n<div id=x>\n<i>2</i>\n</div>");
  assert.deepEqual(r.report.filter((x) => !x.ok).length, 3);
  assert.match(r.report.find((x) => /overlaps/.test(x.message)).message, /edit 2-4/);
  assert.equal(applyLineActions(src, [{ tool: "insert", after: 0, text: "<p>top</p>" }]).html.split("\n")[0], "<p>top</p>");
  assert.equal(applyLineActions(src, [{ tool: "replace", find: "<b>1</b>", with: "<b>$& 2</b>" }]).html.includes("<b>$& 2</b>"), true, "replacement text is literal");
  assert.equal(applyLineActions(src, [{ tool: "element", op: "text", id: "x", html: "hi" }]).html.includes("<div id=x>hi</div>"), true);
  assert.equal(applyLineActions(src, [{ tool: "write", html: "<p>new</p>" }]).html, "<p>new</p>");
});

test("line tools: the reply parser keeps code intact, and reads, greps, reverts and finishes", () => {
  const r = parseAgentReply('<review>{"score":40,"defects":["a","b"]}</review>\n<say>I fix it</say>\n<edit from="3" to="4" was="x">\nif (a < b && c > "d") {\n  x();\n}\n</edit><insert after="9"><div class="edit">y</div></insert><delete from="12"/><replace all><find>a\\b</find><with>"c"</with></replace><element op="attr" id="q" name="class" value="k"/><read from="2" to="8"/><grep>foo(bar</grep>');
  assert.equal(r.score, 40); assert.equal(r.say, "I fix it");
  assert.deepEqual(r.actions[0], { tool: "edit", from: 3, to: 4, text: '\nif (a < b && c > "d") {\n  x();\n}\n', was: "x" });
  assert.deepEqual(r.actions.map((a) => a.tool), ["edit", "insert", "delete", "replace", "element"]);
  assert.equal(r.actions[2].to, 12); assert.equal(r.actions[3].all, true);
  assert.deepEqual(r.looks, [{ tool: "read", from: 2, to: 8 }, { tool: "grep", pattern: "foo(bar" }]);
  assert.equal(parseAgentReply("<revert/>").revert, true);
  assert.deepEqual(parseAgentReply('<done verdict="ship">great</done>').done, { verdict: "ship", note: "great" });
  assert.equal(parseAgentReply("<write>```html\n<p>x</p>\n```</write>").actions[0].html, "<p>x</p>");
  assert.equal(parseAgentReply("<write><p>cut off").actions[0].html, "<p>cut off", "a truncated write still parses (the browser decides)");
  assert.deepEqual(parseAgentReply("I think it is fine"), { actions: [], looks: [], revert: false, defects: [] });
  assert.match(look("a\nfoo\nb", [{ tool: "grep", pattern: "FOO" }, { tool: "read", from: 2, to: 9 }]), /2\| foo[\s\S]*read 2-3/);
  assert.equal(numbered("a\nb\nc\nd", [[1, 1], [4, 4]]), "   1| a\n   ...\n   4| d");
  const one = `<div id="a">${"<p>word word word</p>".repeat(20)}</div><script>var s="</p><p>";${"x();".repeat(80)}</script>`;
  const l = toLines(one);
  assert.ok(l.split("\n").length > 15); assert.ok(l.includes('var s="</p><p>";'), "scripts are never reflowed");
  assert.equal(toLines(l), l);
});

test("line CRUD for chat edits: lines, insertLines, deleteLines share the shown numbering; the context shows numbers", () => {
  const src = "<ul>\n<li>a</li>\n<li>b</li>\n</ul>";
  const r = applyHtmlEdits(src, [{ op: "deleteLines", from: 2 }, { op: "insertLines", after: 3, html: "<li>c</li>" }, { find: "<li>b</li>", replace: "<li>B</li>" }]);
  assert.equal(r.html, "<ul>\n<li>B</li>\n<li>c</li>\n</ul>");
  assert.ok(r.report.every((x) => x.ok));
  assert.equal(applyHtmlEdits(src, [{ op: "lines", from: 2, to: 2, html: "<li>z</li>", was: "<li>stale</li>" }]).changed, false);
  assert.match(visualEditingContext([{ id: "v", html: src }]), /2\| <li>a<\/li>/);
});

test("agent turn: edits by line, corrects itself when nothing applied, answers reads, and accepts other reply styles", async () => {
  const base = { html: "<div id=\"a\">\n<b>one</b>\n<i>two</i>\n</div>", query: "q", issues: [{ rule: "cramped", severity: "warn", message: "m" }], shots: [{ what: "as it opens", src: SHOT }], pass: 1, rounds: 6 };
  const run = async (...replies) => { const prompts = []; const r = await polishOnce(base, { sanitize: SAN, timeoutMs: 60_000, generateText: async ({ prompt, images }) => { prompts.push(prompt); assert.equal(images?.length, 1); return replies.shift(); } }); return { r, prompts }; };
  const ok = await run('<review>{"score":60,"defects":["d"]}</review><say>s</say><edit from="2" to="2"><b>ONE</b></edit>');
  assert.equal(ok.r.changed, true); assert.match(ok.r.html, /ONE/); assert.equal(ok.r.calls, 1); assert.deepEqual(ok.r.did, ["edit 2: -1 +1"]);
  assert.match(ok.prompts[0], /   2\| <b>one<\/b>/);
  const retry = await run('<edit from="77" to="77">x</edit>', '<edit from="3" to="3"><i>2</i></edit>');
  assert.equal(retry.r.calls, 2); assert.match(retry.prompts[1], /NOT applied[\s\S]*there are 4 lines/); assert.match(retry.r.html, /<i>2<\/i>/);
  const reads = await run("<grep>two</grep>", '<done verdict="ship">fine</done>');
  assert.match(reads.prompts[1], /grep "two": \n\s+3\| <i>two/); assert.equal(reads.r.done.verdict, "ship"); assert.equal(reads.r.changed, false);
  const json = await run('<review>{"score":1}</review><edits>[{"find":"<b>one</b>","replace":"<b>\nuno</b>"}]</edits>');
  assert.match(json.r.html, /uno/, "JSON edits with a raw line break in a string");
  const bare = await run('<html><div id="a"><b>neu</b><i>zwei</i></div></html>');
  assert.match(bare.r.html, /neu/);
  const junk = await run("no idea", "still none", "nope");
  assert.equal(junk.r.changed, false); assert.ok(junk.r.failed.length);
  const evil = await run('<edit from="2" to="2"><b onclick="x()">k</b><iframe src="https://evil.example"></iframe></edit>');
  assert.ok(!/iframe/.test(evil.r.html), "the sanitizer still owns what reaches the page");
});

test("judge: blind and order-independent, needs pictures of both, and a bad answer is no verdict", async () => {
  const side = (s) => ({ shots: [{ what: "x", src: `data:image/jpeg;base64,${s}` }], issues: [] });
  const pickB = async ({ images }) => JSON.stringify({ better: images[0].endsWith("BBBB") ? "A" : "B", why: "w" });
  for (const flip of [false, true]) assert.equal((await judgePair({ query: "q", before: side("AAAA"), after: side("BBBB") }, { generateText: pickB, timeoutMs: 1000, flip })).winner, "after");
  assert.equal(await judgePair({ query: "q", before: side("AAAA"), after: { shots: [] } }, { generateText: pickB, timeoutMs: 1000 }), null);
  assert.equal(await judgePair({ query: "q", before: side("AAAA"), after: side("BBBB") }, { generateText: async () => "A is better", timeoutMs: 1000 }), null);
  const res = await createReviewResponse({ query: "q", judge: { before: side("AAAA"), after: { shots: [{ src: "javascript:alert(1)" }] } } }, { sanitize: SAN, generateText: pickB });
  assert.equal(res.status, 400);
});

test("review endpoint: polish turns return the working copy, the reviewer's name and never a worse status than the truth", async () => {
  const body = { html: html(1), query: "trip", issues: [], iteration: 2, maxIterations: 6, polish: { shots: [], layout: "l", transcript: ["Turn 1: x", 7], uncommitted: true } };
  let prompt = "";
  const res = await createReviewResponse(body, { sanitize: SAN, critic: "m1", generateText: async (o) => { prompt = o.prompt; return '<review>{"score":70}</review><say>ok</say><replace><find>Go</find><with>Start</with></replace>'; } });
  const j = await res.json();
  assert.equal(j.critic, "m1"); assert.equal(j.changed, true); assert.match(j.html, /Start/); assert.equal(j.sighted, false);
  assert.match(prompt, /WORKING COPY/); assert.match(prompt, /Turn 1: x/); assert.match(prompt, /No pictures/);
  assert.equal((await createReviewResponse(body, { sanitize: SAN, generateText: async () => { throw new Error("x"); } })).status, 502);
});

test("design inspector: ships only to review frames, parses, and knows when code on screen is content", () => {
  assert.doesNotThrow(() => new Function(DESIGN_PROBE));
  assert.ok(!buildSrcDoc("<p>x</p>", { sanitizeOptions: { allowScripts: true } }).includes("nxInspect"));
  assert.ok(buildSrcDoc("<p>x</p>", { inspect: true, sanitizeOptions: { allowScripts: true } }).includes("nxInspect"));
  assert.ok(!buildSrcDoc("<p>x</p>", { inspect: true, sanitizeOptions: {} }).includes("nxInspect"));
  assert.equal(asksForCode("explain the JSON schema"), true); assert.equal(asksForCode("a flight tracker"), false);
});

test("kit: sliders get the kit look unless the page styles its own; native controls are styled only inline", () => {
  const o = { camouflage: true, sanitizeOptions: { allowScripts: true, allowForms: true, allowStyleTags: true, allowInlineStyles: true } };
  assert.ok(buildSrcDoc('<input type="range">', o).includes("data-nx-range"));
  assert.ok(!buildSrcDoc('<style>input::-webkit-slider-thumb{color:red}</style><input type="range">', o).includes("data-nx-range"));
  assert.ok(!buildSrcDoc('<input type="range">', { ...o, camouflage: false }).includes("data-nx-range"), "a framed page keeps its own controls");
});

test("kit: every control class is styled and taught to the writer and the design agent; 3D prompts do not carry it", () => {
  const p = buildFlowPrompt({ allowScripts: true });
  for (const c of CONTROL_CLASSES) { assert.ok(PRIMITIVES_CSS.includes(`.${c}`), c); assert.ok(p.includes(c), `${c} not taught`); assert.ok(POLISH_SYSTEM.includes(c), `${c} unknown to the agent`); }
  const three = planByRules({ query: "show me a 3D robot", turns: 0, hasData: false, hasTemplates: false, visuals: "always" });
  assert.ok(!buildFlowPrompt({ allowScripts: true, plan: three }).includes("SHOW THE SHAPE OF THE DATA"), "a 3D answer gets the short design frame, not the flat-interface craft");
});
