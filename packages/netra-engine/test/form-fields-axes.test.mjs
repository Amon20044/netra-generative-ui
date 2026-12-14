// Field rules, select placeholders, form buttons and chart axis titles (added for parity with OpenUI's benchmark scenarios).
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderUi, renderChart, normalizeChart, checkUiTuples, UI_SIGNATURE_SET, normalizeUi as normUi } from "../dist/uikit/index.js";

const strip = (html) => html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<script[\s\S]*?<\/script>/g, "");

test("form fields carry rules: required, min and max length, email type, textarea rows", () => {
  const html = strip(renderUi({ type: "Form", fields: [
    { name: "name", label: "Name", placeholder: "Your full name", rules: ["required", "minLength:2"] },
    { name: "email", label: "Email", placeholder: "you@example.com", rules: ["required", "email"] },
    { name: "site", label: "Website", kind: "url" },
    { name: "message", label: "Message", kind: "textarea", placeholder: "How can we help?", rows: 6, required: true, maxLength: 500 },
  ], submit: { label: "Submit", ask: "Send {name}" } }));
  assert.match(html, /name="name"[^>]*placeholder="Your full name" required minlength="2"/);
  assert.match(html, /type="email" name="email"[^>]*required/);
  assert.match(html, /type="url" name="site"/);
  assert.match(html, /<textarea[^>]*rows="6"[^>]*placeholder="How can we help\?" required maxlength="500"/);
});

test("a select shows its placeholder until a value is picked", () => {
  const open = strip(renderUi(["Select", "Subject", ["General", "Support"], null, "Select a subject..."]));
  assert.match(open, /<option value="" disabled selected hidden>Select a subject\.\.\.<\/option>/);
  const picked = strip(renderUi(["Select", "Subject", ["General", "Support"], "Support", "Select a subject..."]));
  assert.doesNotMatch(picked, /disabled selected hidden/);
  assert.match(picked, /<option value="Support" selected>/);
});

test("a form gets extra buttons beside submit, each with its own ask", () => {
  const tuple = ["Form", [["name", "Name"]], { label: "Submit", ask: "Send {name}" }, null, null, null, [["Cancel", "Cancel the contact form", "secondary"]]];
  const checked = checkUiTuples(tuple, UI_SIGNATURE_SET);
  assert.deepEqual(checked.issues, []);
  const html = strip(renderUi(tuple));
  assert.match(html, /<button type="submit"[^>]*><span>Submit|<button type="submit"[^>]*>Submit/);
  assert.match(html, /<button type="button" class="nxk-btn" data-variant="secondary" data-nx-action="ask" data-nx-text="Cancel the contact form"><span>Cancel<\/span>/);
});

test("standalone inputs take a type and textareas take rows from their tuples", () => {
  const html = strip(renderUi(["Stack", ["Input", "Email", "you@example.com", null, null, null, "email"], ["Textarea", "Notes", "Anything else?", 5]]));
  assert.match(html, /type="email"[^>]*placeholder="you@example\.com"/);
  assert.match(html, /<textarea[^>]*rows="5"/);
});

test("cartesian charts draw axis titles and keep the plot inside the frame", () => {
  const spec = normalizeChart({ kind: "bar", labels: ["Oct", "Nov"], series: [{ name: "Revenue", values: [198000, 205000] }], xLabel: "Month", yLabel: "Revenue (USD)" });
  assert.equal(spec.xLabel, "Month");
  assert.equal(spec.yLabel, "Revenue (USD)");
  const svg = renderChart(spec, "t");
  assert.match(svg, /class="nxk-tick nxk-axis-title"[^>]*>Month</);
  assert.match(svg, /rotate\(-90\)">Revenue \(USD\)</);
  const plain = renderChart(normalizeChart({ kind: "bar", labels: ["Oct"], series: [{ name: "R", values: [1] }] }), "t");
  assert.doesNotMatch(plain, /nxk-axis-title/);
  const viaTuple = strip(renderUi(["Chart", "line", ["Apr", "May"], [["MRR", [1, 2]]], null, null, null, "Month", "USD"]));
  assert.match(viaTuple, />Month</);
  assert.match(viaTuple, />USD</);
});

test("components that place their own children render each child once", async () => {
  const { UI_SIGNATURES } = await import("../dist/uikit/index.js");
  const owners = UI_SIGNATURES.filter((x) => x.children).map((x) => x.name);
  assert.ok(owners.includes("Carousel") && owners.includes("Dialog"));
  for (const name of owners) {
    const sig = UI_SIGNATURES.find((x) => x.name === name);
    const args = sig.args.map((a) => (a.req ? (a.type === "number" ? 1 : a.name === "code" ? "function draw(){}" : "x") : null));
    while (args.length && args[args.length - 1] === null) args.pop();
    const html = renderUi([name, ...args, ["Text", "only-once-marker"]]);
    const seen = (html.match(/only-once-marker/g) ?? []).length;
    assert.equal(seen, 1, `${name} rendered its child ${seen} times`);
  }
});

test("the UI-only prompt asks for one tuple block, leaves out custom HTML and shows a valid example", async () => {
  const { buildUiOnlyPrompt } = await import("../dist/uikit/index.js");
  const p = buildUiOnlyPrompt();
  assert.match(p, /exactly one block and nothing else/);
  assert.match(p, /<netra-ui use="ui">/);
  assert.doesNotMatch(p, /^Html\(/m);
  assert.match(p, /^Chart\(.*xLabel\?/m);
  const example = JSON.parse(p.match(/\["Input","Email"[^\n]*?\}\]/)[0]);
  assert.deepEqual(checkUiTuples(example, UI_SIGNATURE_SET).issues, []);
  assert.match(renderUi(example), /type="email"[^>]*placeholder="you@example\.com" required/);
});

test("a props object right after the name sets arguments, as models write in JSX style", async () => {
  const { normalizeUi } = await import("../dist/uikit/index.js");
  const t = ["Stack", { gap: "lg" }, ["Heading", "Contact us"], ["Text", "Hello"]];
  assert.deepEqual(checkUiTuples(t, UI_SIGNATURE_SET).issues, []);
  const n = normalizeUi(t);
  assert.equal(n.gap, "lg");
  assert.equal(n.children.length, 2);
  // An object that is real data stays positional: a Form's submit.
  const f = normalizeUi(["Form", [["name", "Name"]], { label: "Send", ask: "Hi {name}" }]);
  assert.equal(f.submit.label, "Send");
});

test("the checker accepts a root list of components and numbers written as strings", () => {
  const r = checkUiTuples([["Heading", "Revenue", "2"], ["Stat", "Total", "$1.2M"]], UI_SIGNATURE_SET);
  assert.deepEqual(r.issues, []);
  assert.equal(r.root.type, "Stack");
  assert.equal(r.root.children[0].level, 2);
});

test("an extra closing bracket after a UI block body is dropped, never shown as text", async () => {
  const { parseFlow } = await import("../dist/parser/index.js");
  const segs = parseFlow('<netra-ui use="ui">["Text","hi"]]]</netra-ui> after');
  assert.deepEqual(segs.map((s) => [s.type, s.content]), [["ui", '["Text","hi"]'], ["text", " after"]]);
});

test("an extra button that repeats the submit button exactly is not drawn twice; any other button is drawn as written", () => {
  const html = renderUi(normUi(["Form", [["message", "Message", "textarea"]], { label: "Send message", ask: "Send {message}" }, null, null, null, [["Send message", null, "primary"], ["Cancel", null, "outline"]]]));
  assert.equal((html.match(/<button/g) || []).length, 2);
  assert.match(html, />Cancel</);
  assert.match(html, /<textarea/);
  const other = renderUi(normUi(["Form", [["message", "Message", "textarea"]], { label: "Send message", ask: "Send {message}" }, null, null, null, [["Submit", null, "primary"], ["Cancel", null, "outline"]]]));
  assert.equal((other.match(/<button/g) || []).length, 3, "a differently labelled button is the author's, whatever its word");
});

test("trailing null padding before children is a skipped slot, a real extra value still fails", () => {
  const ok = checkUiTuples(["Split", "60/40", "lg", null, [["Text", "a"], ["Text", "b"]]], UI_SIGNATURE_SET);
  assert.deepEqual(ok.issues, []);
  const bad = checkUiTuples(["Split", "60/40", "lg", "extra", [["Text", "a"]]], UI_SIGNATURE_SET);
  assert.ok(bad.issues.some((x) => /arguments, takes/.test(x.detail)));
});

test("a Heading level written as a string is the level, never the eyebrow, and a $ unit is a prefix", () => {
  const h = renderUi(normUi(["Heading", "Product Analytics", "1", "Dashboard"]));
  assert.match(h, /nxk-eyebrow">Dashboard</);
  assert.doesNotMatch(h, />1</);
  const c = renderUi(normUi(["Chart", "line", ["Jan", "Feb"], [["MRR", [352, 412]]], "MRR", "$"]));
  assert.match(c, />\$400</);
  assert.doesNotMatch(c, /400 \$/);
});

test("array entries described in the signature are checked and expanded from that description, with no per-component code", () => {
  const tabs = ["Tabs", [["Monthly", ["Stat", "Cost", "$12"]], ["Yearly", ["North", "x"], ["Stat", "Cost", "$120", { bogus: 1 }]]]];
  const { issues } = checkUiTuples(tabs, UI_SIGNATURE_SET);
  assert.deepEqual(issues.map((i) => [i.cls, i.path]), [
    ["hallucinated-component", "Tabs.tabs[1].children[0]:"],
    ["signature-mismatch", "Tabs.tabs[1].children[1]:Stat.bogus"],
  ]);
  // a component list written as one argument is flattened, as the renderer reads it
  assert.deepEqual(checkUiTuples(["Tabs", [["A", [["Stat", "x", 1], ["Stat", "y", 2]]]]], UI_SIGNATURE_SET).issues, []);
  // a missing label is a missing required field of the entry
  assert.deepEqual(checkUiTuples(["Tabs", [[null, ["Stat", "x", 1]]]], UI_SIGNATURE_SET).issues.map((i) => i.cls), ["required-field"]);
  const t = JSON.stringify(normUi(tabs));
  assert.match(t, /"label":"Monthly"/);
  assert.match(t, /"label":"Yearly"/);
});

test("a choice starts empty unless a live formula on the form reads it", () => {
  const checked = (html) => (html.match(/ checked/g) ?? []).length;
  // a quiz: nothing is chosen for the person
  assert.equal(checked(renderUi(normUi(["Form", [["q1", "Closest planet?", "radio", ["Mercury", "Venus"]], ["q2", "Red planet?", "radio", ["Mars", "Jupiter"]]], { label: "Check", ask: "grade {q1} {q2}" }]))), 0);
  // a calculator: the formula reads `term`, so the first term is chosen and the result shown matches it
  assert.equal(checked(renderUi(normUi(["Form", [["term", "Term", "radio", ["15", "30"]], ["loan", "Loan", "number", null, 200000]], null, null, [["Monthly", "loan/term/12", "currency"]]]))), 1);
  // a calculator whose formula does not read the choice leaves it empty
  assert.equal(checked(renderUi(normUi(["Form", [["colour", "Colour", "radio", ["Red", "Blue"]], ["loan", "Loan", "number", null, 200000]], null, null, [["Twice", "loan*2", "currency"]]]))), 0);
  // a value the model gave is kept either way
  assert.equal(checked(renderUi(normUi(["Form", [["q1", "Pick", "radio", ["A", "B"], "B"]], { label: "Go", ask: "x" }]))), 1);
});
