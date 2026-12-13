import test from "node:test";
import assert from "node:assert/strict";
import {
  UI_BRANCHES, UI_COMPONENTS, UI_EXAMPLES, UI_RECIPES, UI_SIGNATURES, buildUiTreePrompt, callUiCatalogTool, checkUiTuples, nxkCalc, nxkFormat,
  normalizeUi, pickUiBranches, qrMatrix, renderUi, UI_SIGNATURE_SET, uiLs, uiRead, uiSearch, UIKIT_RUNTIME,
} from "../dist/uikit/index.js";

test("calc: arithmetic, precedence, percent literals, functions and finance helpers", () => {
  assert.equal(nxkCalc("2+3*4", {}), 14);
  assert.equal(nxkCalc("-2^2", {}), -4);
  assert.equal(nxkCalc("2^3^2", {}), 512);
  assert.equal(nxkCalc("(1+2)*3", {}), 9);
  assert.equal(nxkCalc("50% * 80", {}), 40);
  assert.equal(nxkCalc("if(x > 10, 1, 2)", { x: 12 }), 1);
  assert.equal(nxkCalc("round(pi, 2)", {}), 3.14);
  assert.equal(Math.round(nxkCalc("pmt(6.4/100/12, 360, 520000)", {})), 3253);
  assert.equal(nxkCalc("pmt(0, 10, 1000)", {}), 100);
  assert.equal(Math.round(nxkCalc("fv(0, 10, 100, 10)", {})), 200);
});

test("calc: a formula can never reach code (no properties, no unknown names or calls, bounded input)", () => {
  for (const bad of ["constructor", "x.constructor", "alert(1)", "this", "globalThis", "[1]", "'a'", "x=1", "process.exit()", "__proto__", "1;2", "toString()"]) {
    assert.throws(() => nxkCalc(bad, { x: 1 }), undefined, bad);
  }
  assert.throws(() => nxkCalc("hasOwnProperty(1)", {}));
  assert.equal(nxkFormat(NaN, {}), "–");
  assert.equal(nxkFormat(1234.5, { format: "currency" }), "$1,235");
  assert.equal(nxkFormat(6.4, { suffix: "%" }), "6.4%");
  // the browser runtime embeds the same evaluator
  assert.match(UIKIT_RUNTIME, /var nxkCalc=/);
});

test("live calculator: results and the chart are computed on the server for the first paint", () => {
  const html = renderUi(["Form", [["price", "Price", "slider", [100000, 900000, 10000], 520000, "currency"], ["rate", "Rate", "slider", [1, 10, 0.1], 6.4], ["years", "Term", "radio", ["15", "30"], "30"]], null, "Mortgage", [["Monthly", "pmt(rate/100/12, years*12, price)", "currency"]], { expr: "price*t", x: "t", from: 0, to: "years" }]);
  assert.match(html, /\$3,253/);
  assert.match(html, /data-nxk-calc-chart/);
  assert.match(html, /class="nxk-calc-line" d="M0\.0 /);
  assert.match(html, /type="range"[^>]*min="100000" max="900000" step="10000" value="520000"/);
  assert.match(html, /type="radio" name="years" value="30" checked/);
  // a plain form keeps its submit; a live one does not need one
  assert.match(renderUi(["Form", [["email", "Email"]], { label: "Join", ask: "Sign me up as {email}" }]), /type="submit"/);
});

test("every catalogue component has an example that renders, and every example passes the strict checker", () => {
  const missing = UI_COMPONENTS.filter((c) => c.name !== "Html" && !(c.name in UI_EXAMPLES) && !["Stack", "Row", "Section", "Separator", "Heading", "Text", "Badge", "Button", "Avatar", "Icon", "Image", "Quote", "Kbd", "Empty"].includes(c.name));
  assert.deepEqual(missing.map((c) => c.name), []);
  for (const [name, ex] of Object.entries(UI_EXAMPLES)) {
    const html = renderUi(ex);
    assert.ok(html.length > 40, `${name} renders`);
    const tree = normalizeUi(ex);
    assert.equal(tree?.type, name, `${name} keeps its type`);
    const issues = checkUiTuples(ex, UI_SIGNATURE_SET).issues.filter((i) => i.cls !== "enum-mismatch");
    assert.deepEqual(issues, [], `${name}: ${JSON.stringify(issues)}`);
  }
  for (const r of UI_RECIPES) assert.ok(renderUi(r.tree).length > 100, r.name);
});

test("single controls, overlays and agent elements render accessible, script-free markup", () => {
  assert.match(renderUi(["Switch", "Email receipts", "After every payout", true]), /role="switch"[^>]*checked/);
  assert.match(renderUi(["InputOTP", "Code", 6]), /autocomplete="one-time-code"[^>]*maxlength="6"/);
  assert.equal((renderUi(["InputOTP", "Code", 6]).match(/nxk-otp-slot/g) || []).length, 6);
  assert.match(renderUi(["Dialog", "Open", "Invite people", "Body"]), /popovertarget="[^"]+"[\s\S]*popover>/);
  assert.match(renderUi(["Tool", "search", "error", { q: 1 }, undefined, { error: "timeout" }]), /data-st="bad"/);
  assert.match(renderUi(["QRCode", "https://example.com"]), /<svg class="nxk-qr-svg"/);
  assert.ok(qrMatrix("hello").length === 21);
  assert.match(renderUi(["FileTree", ["src/a.ts", "src/b/c.ts", "README.md"]]), /<details open><summary>[\s\S]*src[\s\S]*c\.ts/);
});

test("data that starts with a component's name stays data: injected children only follow the required arguments", () => {
  const t = normalizeUi(["Table", ["Task", "Owner"], [["Ship", "Ada"]]]);
  assert.deepEqual(t.columns, ["Task", "Owner"]);
  assert.equal(t.children, undefined);
  const steps = normalizeUi(["Steps", [["Deploy", "", "current"]], ["Button", "Retry"]]);
  assert.equal(steps.children?.[0]?.type, "Button");
});

test("tree: ls, read and search walk the catalogue top-down; the tools wrap them", () => {
  assert.match(uiLs("/"), /\/ui[\s\S]*\/recipes[\s\S]*\/rules/);
  assert.match(uiLs("/ui"), /\/ui\/agent[\s\S]*ChainOfThought/);
  assert.match(uiLs("/ui/forms"), /^Input\(/m);
  assert.match(uiRead("/ui/agent/Tool"), /Tool\(name[\s\S]*When:[\s\S]*Example: \["Tool"/);
  assert.match(uiRead("/ui/x/Modal"), /^Dialog\*?\(/);
  assert.match(uiRead("/recipes/settings-list"), /^Settings list\. When:/);
  assert.match(uiSearch("loan payment calculator").split("\n")[0], /live-calculator|Form/);
  assert.match(callUiCatalogTool("ui_search", { query: "verification code" }), /InputOTP/);
  assert.match(callUiCatalogTool("nope"), /Unknown tool/);
  // every component sits in exactly one branch
  const all = UI_BRANCHES.flatMap((b) => b.components);
  assert.equal(new Set(all).size, all.length);
  for (const c of UI_COMPONENTS) assert.ok(all.includes(c.name), `${c.name} has a branch`);
  for (const sig of UI_SIGNATURES) assert.ok(all.includes(sig.name), `${sig.name} has a branch`);
});

test("tree prompt: core in full, asked branches in full, the rest as an index; branches picked from the question", () => {
  const core = buildUiTreePrompt();
  assert.match(core, /^Form\(/m);
  assert.doesNotMatch(core, /^ChainOfThought\(/m);
  assert.match(core, /ChainOfThought/); // still named in the index
  const agent = buildUiTreePrompt({ branches: ["agent"] });
  assert.match(agent, /^ChainOfThought\(/m);
  assert.ok(core.length < 5200, `core tree prompt is ${core.length}`);
  assert.deepEqual(pickUiBranches("show the agent's tool calls and test results"), ["agent"]);
  assert.ok(pickUiBranches("design a settings page").includes("navigation"));
  assert.deepEqual(pickUiBranches("how much will my mortgage cost"), []);
});

test("a calculator written the way models write it still computes (named field objects, {braces}, loan-order pmt)", () => {
  const spec = { type: "Form", title: "Rate and down payment", fields: [["rate", "Interest rate", { type: "slider", min: 4.5, max: 8, step: 0.125, value: 6.5, format: "percent" }], ["down", "Down payment", { type: "slider", min: 5, max: 30, value: 20, format: "percent" }]], results: [["Loan amount", "600000*(1-{down}/100)", "currency"], ["Monthly payment", "pmt(600000*(1-{down}/100),{rate},30)", "currency"]], chart: { expr: "pmt(480000,{rate},30)", x: "rate", from: 4.5, to: 8 } };
  const html = renderUi(spec);
  assert.equal((html.match(/type="range"/g) || []).length, 2);
  assert.match(html, /<span>Interest rate/);
  assert.match(html, /\$480,000/);
  assert.match(html, /\$3,034/);
  assert.match(html, /class="nxk-calc-line" d="M/);
  assert.equal(Math.round(nxkCalc("pmt(480000, 6.5, 30)", {})), Math.round(nxkCalc("pmt(0.065/12, 360, 480000)", {})));
});
