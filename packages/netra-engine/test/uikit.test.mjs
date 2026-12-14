// Netra UI: the two kinds of UI (predefined components and layouts, sandboxed custom code), the parser that turns whatever a model
// writes into a clean tree, empty-part pruning, tables, charts, flowchart edges, themes, icons and the OpenUI blocks.
import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeUi, renderUi, resolveUiType, resolveUiLayout, expandUiLayout, UI_LAYOUTS, UI_COMPONENTS, parseFlowEdges, normalizeChart,
  themeVars, themeCss, NETRA_THEMES, buildUiCatalogPrompt, buildUiLayoutPrompt,
  UI_SIGNATURES, signatureSet, buildSignaturePrompt, checkUiTuples, parseUiTuples, extractUiJson,
  defineUiComponent, createUiCatalog, applyUiDelta, UiDeltaStream, UIKIT_CSS,
} from "../dist/uikit/index.js";
import { buildSrcDoc } from "../dist/iframe/index.js";
import { registerIcons, prepareSvgIcon, resolveIcon, renderIcon, buildIconCatalog } from "../dist/icons/index.js";
import { createNetraOpenUI } from "../dist/openui/index.js";

const types = (n, out = []) => { if (!n) return out; out.push(n.type); for (const c of n.children ?? []) types(c, out); return out; };

test("names: aliases, prefixes and plurals reach the right component; layout names never shadow a component", () => {
  assert.equal(resolveUiType("DataTable"), "Table");
  assert.equal(resolveUiType("shadcn:Callout"), "Alert");
  assert.equal(resolveUiType("ui.Tabs"), "Tabs");
  assert.equal(resolveUiType("nonsense-widget"), undefined);
  for (const l of UI_LAYOUTS) for (const n of [l.name, ...(l.aliases ?? [])]) assert.equal(resolveUiType(n), undefined, `${n} must stay a layout`);
  assert.equal(resolveUiLayout("kpi dashboard"), "Dashboard");
  assert.equal(normalizeUi({ type: "H3", text: "Title" }).level, 3);
  assert.equal(normalizeUi({ type: "BarChart", labels: ["a"], series: [{ name: "s", values: [1] }] }).kind, "bar");
  assert.equal(normalizeUi({ Card: { title: "Shorthand" } }).type, "Card");
  assert.equal(normalizeUi({ columns: ["A"], rows: [[1]] }).type, "Table", "shape decides when the type is missing");
});

test("predefined layouts: data only in, ordinary components out, empty slots never drawn", () => {
  const full = normalizeUi({ type: "Dashboard", summary: "Up this quarter.", kpis: [["Revenue", "$48k", 0.12, [1, 2, 3]], { label: "Churn", value: "2%" }, "NPS: 61"], chart: { kind: "line", labels: ["a", "b"], series: [{ name: "x", values: [1, 2] }] }, table: { columns: ["A"], rows: [[1]] }, insights: ["Pro drives growth"], actions: [{ label: "Dig in", ask: "Why?" }] });
  assert.deepEqual(types(full).filter((t) => t !== "Stat"), ["Stack", "Text", "Grid", "Chart", "Table", "Card", "List", "Button"]);
  assert.equal(types(full).filter((t) => t === "Stat").length, 3, "tuples, objects and 'label: value' strings all become stats");
  const sparse = normalizeUi({ type: "Dashboard", kpis: [["Revenue", "$48k"], ["Blank", ""]], chart: { kind: "bar", labels: [], series: [] }, table: { columns: ["A"], rows: [] }, insights: [] });
  assert.deepEqual(types(sparse), ["Grid", "Stat"], "empty chart, table, insights and the blank stat are left out; a lone child loses its wrapper");
  assert.equal(normalizeUi({ type: "Guide", steps: [] }), null, "nothing to say renders nothing");
  const cmp = normalizeUi({ layout: "versus", items: [{ name: "A", pros: ["fast"], best: true }, { name: "B", cons: ["slow"] }], criteria: [{ label: "Speed", values: ["Fast", "Slow"] }], verdict: "Pick A" });
  assert.ok(types(cmp).includes("Table") && types(cmp).includes("Alert"));
  for (const name of ["Report", "Detail", "Guide"]) assert.ok(expandUiLayout({ type: name }), name);
  assert.equal(expandUiLayout({ type: "Card" }), null);
  assert.match(buildUiLayoutPrompt(), /Dashboard[\s\S]*Compare/);
});

test("pruning: blank parts disappear at any depth instead of showing empty frames", () => {
  assert.equal(normalizeUi({ type: "Stack", children: [{ type: "Card" }, { type: "Grid", children: [] }, { type: "Table", rows: [] }, { type: "Text", text: "  " }, { type: "Image", src: "javascript:alert(1)" }] }), null);
  const tabs = normalizeUi({ type: "Tabs", tabs: [{ label: "Empty", children: [] }, { label: "Full", children: ["Hello"] }] });
  assert.deepEqual(tabs.tabs.map((t) => t.label), ["Full"]);
  const acc = normalizeUi({ type: "Accordion", items: [{ title: "No answer" }, { title: "Q", text: "A" }] });
  assert.equal(acc.items.length, 1);
  assert.equal(renderUi({ type: "Stack", children: [] }), "");
  const kept = normalizeUi({ type: "Empty", title: "No results yet" });
  assert.equal(kept.type, "Empty", "an explicit empty state is a choice, so it stays");
});

test("grid: at most three per row, balanced rows, small items keep their columns on phones", () => {
  const grid = (n, type = "Card") => renderUi({ type: "Grid", children: Array.from({ length: n }, (_, i) => ({ type, title: `T${i}`, label: `L${i}`, value: String(i) })) });
  assert.match(grid(4), /--tracks:2/, "4 become 2 + 2");
  const five = grid(5);
  assert.match(five, /--tracks:6/);
  assert.deepEqual([...five.matchAll(/grid-column:span (\d)/g)].map((m) => m[1]), ["2", "2", "2", "3", "3"], "5 become 3 + 2, the short row filled");
  assert.match(grid(3, "Stat"), /data-keep/);
  assert.doesNotMatch(grid(3, "Card"), /data-keep/);
});

test("tables: a column's type comes from its values; badge tones and sign colours are declared, never read from words or headers", () => {
  const rows = [["Northwind", "₹182,000", "18%", "Healthy"], ["Acme", "₹94,000", "-6%", "At risk"], ["Umbrella", "₹38,000", "-21%", "Critical"], ["Globex", "₹61,000", "2%", "Pending"]];
  const plain = renderUi({ type: "Table", columns: ["Account", "MRR", "Growth", "Status"], rows });
  assert.match(plain, /<td style="text-align:right" class="nxk-num" data-v="182000"/, "numbers align right and sort as numbers");
  assert.doesNotMatch(plain, /data-tone=/, "a header called Status or Growth colours nothing by itself");
  const html = renderUi({ type: "Table", columns: ["Account", "MRR", { label: "Growth", signed: true }, { label: "Status", format: "badge", tones: { Healthy: "good", "At risk": "warn", Critical: "bad" } }], rows });
  assert.match(html, /data-tone="good">Healthy/);
  assert.match(html, /data-tone="warn">At risk/);
  assert.match(html, /data-tone="bad">Critical/);
  assert.match(html, /data-variant="soft">Pending/, "a value with no declared tone is a neutral badge");
  assert.match(html, /nxk-delta" data-tone="bad">-6%/);
  assert.match(html, /nxk-delta" data-tone="good">\+18%/);
  const other = renderUi({ type: "Table", columns: ["Cuenta", { label: "Estado", format: "badge", tones: { Fallido: "bad" } }], rows: [["A", "Fallido"]] });
  assert.match(other, /data-tone="bad">Fallido/, "any language, because the author says it");
  const big = renderUi({ type: "Table", columns: ["n"], rows: Array.from({ length: 23 }, (_, i) => [i]) });
  assert.match(big, /type="search"/);
  assert.equal((big.match(/data-page-hidden/g) ?? []).length, 13, "10 rows per page");
  assert.match(renderUi({ type: "Table", rows: [{ name: "a", ok: true }] }), /nxk-bool/, "object rows infer columns");
});

test("charts: every common data shape becomes one spec", () => {
  assert.deepEqual(normalizeChart({ labels: ["a", "b"], series: [{ name: "s", values: [1, 2] }] }).series[0].values, [1, 2]);
  assert.deepEqual(normalizeChart({ data: [{ label: "a", value: 3 }, { label: "b", value: 4 }] }).labels, ["a", "b"]);
  assert.equal(normalizeChart({ kind: "donut", labels: ["a"], values: [5] }).kind, "donut");
  assert.equal(normalizeChart({ kind: "bar", labels: [], series: [] }), null);
  const svg = renderUi({ type: "Chart", kind: "area", labels: ["a", "b", "c"], series: [{ name: "s", values: [1, 3, 2] }] });
  assert.match(svg, /<linearGradient id="[\w-]+"/, "area fills fade out");
  assert.match(svg, /fill="url\(#[\w-]+\)"/);
  const spec = { type: "Chart", kind: "area", labels: ["a", "b"], series: [{ name: "s", values: [1, 2] }] };
  assert.equal(renderUi(spec, { idPrefix: "x" }), renderUi(spec, { idPrefix: "x" }), "gradient ids match between server and client");
});

test("flowchart edges: arrows, dashed loops, labels and objects; unknown ids are dropped", () => {
  const ids = new Set(["a", "b", "c"]);
  const edges = parseFlowEdges(["a>b", "b~>a:retry", { from: "b", to: "c", label: "ok" }, "a>ghost"], ids);
  assert.equal(edges.length, 3);
  assert.equal(edges[1].style, "dashed");
  assert.equal(edges[1].label, "retry");
});

test("custom code: raw inside a Netra frame, its own sandboxed frame when inline, never same-origin", () => {
  const spec = { type: "Html", title: "Widget", html: '<b>hi</b><script>parent.document.cookie</script>', css: "b{color:red}" };
  assert.match(renderUi(spec), /<div class="nxk-html"><style>b\{color:red\}<\/style><b>hi<\/b>/);
  const inline = renderUi(spec, { mode: "inline", vars: { "--nx-primary": "#e7754a", "--bad": "x;}body{display:none" } });
  assert.match(inline, /<iframe class="nxk-frame" sandbox="allow-scripts allow-forms"/);
  assert.doesNotMatch(inline, /allow-same-origin/);
  assert.doesNotMatch(inline, /<b>hi<\/b>/, "markup lives only inside srcdoc, escaped");
  assert.match(inline, /--nx-primary:#e7754a/);
  assert.doesNotMatch(inline, /--bad:/, "unsafe theme values are dropped");
  assert.match(inline, /nxk-frame-size/, "the frame reports its height");
});

test("ids: a stable prefix gives identical server and client HTML", () => {
  const spec = { type: "Accordion", items: [{ title: "Q", text: "A" }] };
  assert.equal(renderUi(spec, { idPrefix: "r1" }), renderUi(spec, { idPrefix: "r1" }));
  assert.match(renderUi(spec, { idPrefix: ":r1:" }), /name="r1acc1"/);
});

test("themes: one theme object for frames and inline UI; unsafe values never reach CSS", () => {
  const v = themeVars({ colorScheme: "dark", background: "#000", primary: "red;}*{x:y", palette: ["#111", "#222"], tokens: { "--success": "#0f0", "bad name": "#f00" } });
  assert.equal(v["color-scheme"], "dark");
  assert.equal(v["--nx-bg"], "#000");
  assert.equal(v["--nx-primary"], undefined);
  assert.equal(v["--palette-2"], "#222");
  assert.equal(v["--nx-good"], "#0f0", "--success drives the good tone");
  assert.ok(!Object.keys(v).includes("bad name"));
  assert.match(themeCss(NETRA_THEMES.light, ".x"), /^\.x\{color-scheme:light;--nx-bg:#ffffff/);
});

test("your own icons: name, SVG and description in; sanitised, theme-coloured, listed for the model, found by plain name", () => {
  const svg = '<svg viewBox="0 0 32 32" onload="x()"><script>bad()</script><path fill="#ff0000" style="stroke:#00f" d="M0 0h32v32z" onclick="y()"/><use href="https://evil.example/x.svg#a"/><a href="https://evil"><circle r="3"/></a></svg>';
  const r = registerIcons({ "Acme Logo": { svg, description: "Acme company logo" }, broken: "not an svg", empty: "<svg></svg>" }, { set: "brand" });
  assert.deepEqual(r.added, ["acme-logo"]);
  assert.deepEqual(r.skipped.map((s) => s.name), ["broken", "empty"]);
  const html = renderIcon("acme-logo");
  assert.match(html, /data-icon-name="brand:acme-logo"/);
  assert.match(html, /fill="currentColor"/);
  assert.doesNotMatch(html, /#ff0000|#00f|onclick|onload|script|evil/);
  assert.equal(resolveIcon("brand:acme-logo").exact, true);
  assert.equal(resolveIcon("rocket").set, "lucide", "built-in names still resolve to the built-in set");
  assert.match(buildIconCatalog(), /acme-logo \(Acme company logo\)/);
  const kept = prepareSvgIcon('<svg viewBox="0 0 24 24"><linearGradient id="g"><stop stop-color="#f00"/></linearGradient><rect fill="url(#g)" width="24" height="24"/></svg>', { id: "logo", keepColors: true });
  assert.match(kept.node, /id="ni-logo-g"[\s\S]*url\(#ni-logo-g\)/, "ids are scoped so two icons never collide");
  assert.ok("error" in prepareSvgIcon("x".repeat(30_000)));
});

test("catalogue prompt: compact form keeps every component name", () => {
  const compact = buildUiCatalogPrompt(undefined, true);
  for (const c of UI_COMPONENTS) assert.ok(compact.includes(c.name), c.name);
  assert.ok(compact.length < buildUiCatalogPrompt().length);
});

test("OpenUI: predefined Ui and sandboxed Custom blocks; an empty block is skipped quietly; one broken block never sinks the rest", () => {
  const read = (src) => createNetraOpenUI().push(src, true);
  const ok = read('root = Lesson("Q3", [a, b, c])\na = Ui({type:"Dashboard",kpis:[["Revenue","$48k",0.12]]})\nb = Custom("Widget","<div>hi</div>")\nc = Note("Done.")');
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.lesson.blocks.map((b) => b.kind), ["Ui", "Custom", "Note"]);
  const empty = read('root = Lesson("Q3", [a, b, c])\na = Ui({type:"Dashboard",kpis:[]})\nb = Grid("Nothing", [])\nc = Note("Still here.")');
  assert.deepEqual(empty.errors, [], "empty blocks are not errors");
  assert.deepEqual(empty.lesson.blocks.map((b) => b.kind), ["Note"]);
  const mixed = read('root = Lesson("Mixed", [a, b])\na = Note("Good block.")\nb = Gears(0, 24, 4)');
  assert.ok(mixed.errors.length, "the broken block is reported");
  assert.deepEqual(mixed.lesson.blocks.map((b) => b.kind), ["Note"], "and the good one still shows");
  assert.ok(read('root = Lesson("All empty", [a])\na = Ui({type:"Guide",steps:[]})').errors.length, "an answer with nothing in it is an error");
});

test("signatures: a tuple tree is the same UI as the object tree, at a fraction of the tokens", () => {
  const objs = { type: "Card", title: "Plan health", children: [{ type: "Grid", children: [{ type: "Stat", label: "MRR", value: "$48k", delta: 0.12, trend: [31, 40, 48] }, { type: "Stat", label: "Churn", value: "2.1%", delta: -0.3 }] }, { type: "Chart", kind: "area", labels: ["Jul", "Aug", "Sep"], series: [{ name: "Revenue", values: [14, 16, 18] }] }] };
  const tup = ["Card", "Plan health", ["Grid", ["Stat", "MRR", "$48k", 0.12, [31, 40, 48]], ["Stat", "Churn", "2.1%", -0.3]], ["Chart", "area", ["Jul", "Aug", "Sep"], [["Revenue", [14, 16, 18]]]]];
  assert.deepEqual(normalizeUi(tup), normalizeUi(objs));
  assert.ok(JSON.stringify(tup).length < JSON.stringify(objs).length * 0.7);
  // Item tuples, a skipped optional (trend where delta would sit), named extras, aliases and layouts.
  const kv = normalizeUi(["KeyValue", [["Region", "EU"], ["Tier", "Pro"]]]);
  assert.deepEqual(kv.items, [{ key: "Region", value: "EU" }, { key: "Tier", value: "Pro" }]);
  assert.deepEqual(normalizeUi(["Stat", "MRR", "$48k", [1, 2, 3]]).trend, [1, 2, 3]);
  assert.equal(normalizeUi(["Table", ["Plan", "MRR"], [["Pro", 1]], { search: true }]).search, true);
  assert.equal(normalizeUi(["KPI", "MRR", "$48k"]).type, "Stat");
  assert.equal(normalizeUi(["Tabs", [["One", ["Text", "a"]], ["Two", ["Text", "b"]]]]).tabs.length, 2);
  assert.ok(types(normalizeUi(["Dashboard", { kpis: [["Revenue", "$1", 0.1]], insights: ["Up"] }])).includes("Stat"));
  // A list of words stays a list of words; a lone word that is not a component is text.
  assert.deepEqual(types(normalizeUi(["Revenue grew", "Churn fell"])), ["Stack", "Text", "Text"]);
  assert.deepEqual(types(normalizeUi(["Card", "Notes", ["Point one", "Point two"]])), ["Card", "Text", "Text"]);
  // Empty parts still disappear.
  assert.equal(normalizeUi(["Card", null, null]), null);
});

test("signatures: the strict checker names every problem by class and never throws", () => {
  const set = signatureSet([
    { name: "Card", args: [{ name: "children", type: "nodes", req: true, allowed: ["Text", "Buttons"] }, { name: "variant", type: "string", enum: ["card", "sunk"] }] },
    { name: "Text", args: [{ name: "text", type: "string", req: true }] },
    { name: "Buttons", args: [{ name: "buttons", type: "nodes", req: true, allowed: ["Button"] }] },
    { name: "Button", args: [{ name: "label", type: "string", req: true }, { name: "variant", type: "string", enum: ["primary", "secondary"] }] },
  ]);
  const ok = checkUiTuples(["Card", [["Text", "Hi"], ["Buttons", [["Button", "Go", "primary"]]]], "sunk"], set);
  assert.deepEqual(ok.issues, []);
  assert.equal(ok.count, 4);
  const cls = (v) => checkUiTuples(v, set).issues.map((i) => i.cls);
  assert.deepEqual(cls(["Card", [["Text", "Hi"]], "glass"]), ["enum-mismatch"]);
  assert.deepEqual(cls(["Card", [["Text"]]]), ["required-field"]);
  assert.deepEqual(cls(["Card", [["Hero", "x"]]]), ["hallucinated-component"]);
  assert.deepEqual(cls(["Card", [["Button", "Go"]]]), ["slot-mismatch"]); // not allowed in Card
  assert.deepEqual(cls(["Card", [["Text", "a", "b"]]]), ["signature-mismatch"]); // excess argument
  assert.deepEqual(cls(["Card", [["Text", 5]]]), ["signature-mismatch"]); // wrong type
  assert.deepEqual(cls(["Card", [["Text", "Hi"]], { tone: "x" }]), ["signature-mismatch"]); // unknown named argument
  assert.deepEqual(cls(["Card", [["Text", "Hi"]], { variant: "card" }]), []); // a known one is fine
  assert.deepEqual(cls({ type: "Card" }), ["root-missing"]);
  assert.deepEqual(parseUiTuples("Sure! ```json\n[\"Card\", [[\"Text\", \"Hi\"]]]\n``` Done.", set).issues, []);
  assert.deepEqual(parseUiTuples('["Card", [["Text", "Hi"]', set).issues.map((i) => i.cls), ["malformed-syntax"]);
  assert.deepEqual(extractUiJson('<think>[x]</think> ["a", "]"] tail').value, ["a", "]"]);
});

test("signatures: the prompt prints one line per component and names repeated child unions once", () => {
  const sigs = [
    { name: "Card", args: [{ name: "children", type: "nodes", req: true, allowed: ["A", "B", "C", "D", "E", "F"] }] },
    { name: "Tab", args: [{ name: "label", type: "string", req: true }, { name: "content", type: "nodes", req: true, allowed: ["A", "B", "C", "D", "E"] }] },
    { name: "Panel", args: [{ name: "content", type: "nodes", allowed: ["A", "B", "C", "D", "E"] }, { name: "size", type: "string", enum: ["sm", "lg"] }] },
  ];
  const p = buildSignaturePrompt(sigs);
  assert.match(p, /^Child types:\nT1 = A\|B\|C\|D\|E\nT2 = T1\|F/);
  assert.match(p, /Tab\(label, content:T1\[\]\)/);
  assert.match(p, /Panel\(content\?:T1\[\], size\?:sm\|lg\)/);
  const own = buildSignaturePrompt(UI_SIGNATURES);
  assert.equal(own.split("\n").length, UI_SIGNATURES.length);
  for (const c of UI_COMPONENTS) assert.ok(UI_SIGNATURES.some((sig) => sig.name === c.name), c.name);
  assert.ok(own.length < buildUiCatalogPrompt(undefined, true).length);
});

test("custom React catalogue and streaming deltas: define, prompt, tuple-parse and patch in place without remounting", () => {
  const catalog = createUiCatalog([
    defineUiComponent({
      name: "WeatherCard",
      description: "Live weather widget",
      aliases: ["Weather"],
      args: [{ name: "city", type: "string", req: true }, { name: "temp", type: "scalar", req: true }, { name: "condition", type: "string" }],
      defaults: { unit: "C" },
    }),
  ]);
  const prompt = catalog.prompt({ deltas: true });
  assert.match(prompt, /WeatherCard\(city:string, temp:scalar, condition\?:string\)/);
  assert.match(prompt, /STREAMING DELTAS/);

  const fromTuple = normalizeUi(["Weather", "Tokyo", 18, "Clear"], { catalog });
  assert.deepEqual(fromTuple, { type: "WeatherCard", unit: "C", city: "Tokyo", temp: 18, condition: "Clear" });

  const stream = new UiDeltaStream(null, { catalog, normalizeNode: (raw) => normalizeUi(raw, { catalog }) });
  stream.push('["replace", {"type":"Stack","id":"root","children":[{"type":"WeatherCard","id":"w1","city":"Tokyo","temp":18}]}]\n');
  stream.push('["patch", "w1", {"temp": 21, "condition": "Sunny"}]\n');
  stream.push('["add", "root", {"type":"Table","id":"t1","columns":["City","Temp"],"rows":[["Tokyo",21]]}]\n');
  stream.push('["append", "t1", "rows", ["Osaka", 19]]\n');
  stream.push('["done"]\n');
  const st = stream.state;
  assert.equal(st.streaming, false);
  assert.equal(st.applied, 4);
  assert.equal(st.tree.children[0].temp, 21);
  assert.equal(st.tree.children[0].condition, "Sunny");
  assert.equal(st.tree.children[1].rows.length, 2);

  const removed = applyUiDelta(st.tree, ["remove", "w1"]);
  assert.equal(removed.children.length, 1);
  assert.equal(removed.children[0].id, "t1");
});

test("iframe color-scheme: dark theme injects matching color-scheme meta and root declaration so Chromium keeps canvas transparent", () => {
  const doc = buildSrcDoc("<div>hello</div>", { camouflage: true, theme: NETRA_THEMES.dark });
  assert.match(doc, /<meta name="color-scheme" content="dark" \/>/);
  assert.match(doc, /color-scheme:dark!important/);
  const inlineCustom = renderUi({ type: "Html", html: "<b>hi</b>" }, { mode: "inline", vars: { "color-scheme": "dark" } });
  assert.match(inlineCustom, /style="color-scheme:dark"/);
  assert.match(inlineCustom, /meta name=&quot;color-scheme&quot; content=&quot;dark&quot;/);
});

test("predefined spatial layouts (Split, TopSplit, Bento) place reusable and custom components without CSS", () => {
  const catalog = createUiCatalog([
    defineUiComponent({ name: "ServiceTile", args: ["name", "status"], description: "Service status tile" }),
  ]);
  const topSplit = normalizeUi(
    {
      type: "TopSplit",
      ratio: "60/40",
      top: { type: "Stat", label: "Uptime", value: "99.98%" },
      left: { type: "ServiceTile", id: "edge", name: "Edge", status: "healthy" },
      right: { type: "Alert", tone: "good", text: "All regions nominal" },
    },
    { catalog },
  );
  assert.equal(topSplit.type, "Stack");
  assert.equal(topSplit.children.length, 2);
  assert.equal(topSplit.children[1].type, "Split");
  assert.equal(topSplit.children[1].ratio, "60/40");
  assert.equal(topSplit.children[1].children[0].type, "ServiceTile");

  const splitHtml = renderUi({
    type: "Split",
    ratio: "70/30",
    left: { type: "Stat", label: "MRR", value: "$48k" },
    right: { type: "Alert", tone: "info", text: "Net retention 118%" },
  });
  assert.match(splitHtml, /class="nxk-split"/);
  assert.match(splitHtml, /--split:minmax\(0,7fr\) minmax\(0,3fr\)/);

  const bentoHtml = renderUi({
    type: "Bento",
    cols: 3,
    cells: [
      { area: "wide", title: "Revenue", child: { type: "Stat", label: "ARR", value: "$576k" } },
      { area: "right", title: "Health", child: { type: "Badge", text: "Healthy", tone: "good" } },
    ],
  });
  assert.match(bentoHtml, /--tracks:3/);
  assert.match(bentoHtml, /grid-column:span 2/);
  assert.match(bentoHtml, /grid-column:span 1/);
  assert.ok(
    UIKIT_CSS.indexOf(".nxk-tabs[data-ready] .nxk-tabpanel[data-hidden]") > UIKIT_CSS.indexOf(":where(.nxk-tabpanel){"),
    "hidden tab panel rule must appear after base .nxk-tabpanel display:flex rule at equal :where() specificity",
  );
});

test("single controls in a column share one quiet panel; a row keeps them side by side", () => {
  const slider = (label, value) => ["Slider", label, 0, 10, value];
  const split = renderUi({ type: "Split", children: [{ type: "Stack", children: [slider("Rate", 5), slider("Years", 3), ["Text", "Drag to compare."]] }, ["Stat", "Payment", "$2,528"]] });
  assert.equal((split.match(/class="nxk-controls"/g) ?? []).length, 1, "both sliders in one panel");
  const panel = split.slice(split.indexOf('class="nxk-controls"'));
  assert.ok(panel.indexOf("Years") < panel.indexOf("Drag to compare."), "the run ends before the text");
  assert.equal((renderUi(slider("Alone", 2)).match(/nxk-controls/g) ?? []).length, 1, "a control on its own is boxed too");
  assert.ok(!renderUi({ type: "Row", children: [slider("A", 1), slider("B", 2)] }).includes("nxk-controls"), "rows keep their layout");
  assert.match(UIKIT_CSS, /\.nxk-card-body \.nxk-controls/, "flat inside a card");
});

test("form fields keep their value in every shape models write", () => {
  const shapes = [
    { name: "loan", label: "Loan", type: "number", value: 400000 },
    ["loan", "Loan", 400000],
    ["loan", "Loan", "currency", 400000],
    ["loan", "Loan", "number", 400000],
    { name: "loan", label: "Loan", type: "currency", default: 400000 },
    { name: "loan", label: "Loan", kind: "number", initial: 400000 },
  ];
  for (const field of shapes) {
    const html = renderUi({ type: "Form", fields: [field, ["rate", "Rate", "percent", 6.5], ["years", "Years", 30]], results: [["Monthly", "pmt(rate/1200,years*12,loan)", "currency"]] });
    assert.match(html, /name="loan" value="400000"/, JSON.stringify(field));
    assert.match(html, /\$2,528/, `computes with ${JSON.stringify(field)}`);
  }
  assert.match(renderUi({ type: "Form", fields: [["term", "Term", "select", ["15", "30"], "30"]] }), /<option value="30" selected>/);
});

test("a payment reads as what you pay, whichever sign habit the formula uses", () => {
  const html = renderUi({ type: "Form", fields: [["rate", "Rate", "slider", [4.5, 7.5, 0.1], 6.5], ["years", "Term", "select", ["15", "30"], "30"]],
    results: [["Monthly payment", "pmt(rate/100/12,years*12,-400000)", "currency"], ["Total paid", "pmt(rate/100/12,years*12,-400000)*years*12", "currency"], ["Total interest", "pmt(rate/100/12,years*12,-400000)*years*12-400000", "currency"]] });
  assert.match(html, />\$2,528</);
  assert.match(html, />\$910,178</);
  assert.match(html, />\$510,178</);
  assert.doesNotMatch(html, />-\$/);
});

test("Lab: one card around a live canvas, controls and readouts from tuples or kit children, nothing dangling", async () => {
  const { renderUi, checkUiTuples, UI_SIGNATURE_SET, UIKIT_RUNTIME, UI_EXAMPLES } = await import("../dist/uikit/index.js");
  const html = renderUi(UI_EXAMPLES.Lab);
  assert.match(html, /class="nxk-lab"[^>]*data-nxk-lab[^>]*data-animate="1"/);
  assert.match(html, /data-k="len"[^>]*min="0.5" max="3" step="0.1" value="1.5"/);
  assert.match(html, /role="switch" data-k="drag"/);
  assert.match(html, /class="nxk-lab-stat" data-key="T"/);
  assert.match(html, /NXK_LABS[\s\S]*function draw\(ctx,w,h,t,dt,v,s,lab\)/);
  assert.ok(!/<\/script[^>]*>[\s\S]*<\/script>[\s\S]*<\/script>/.test(html.replace(/<script>[\s\S]*?<\/script>/, "")), "one script only");
  assert.deepEqual(checkUiTuples(UI_EXAMPLES.Lab, UI_SIGNATURE_SET).issues, []);
  // kit controls written as children become the canvas's controls; a Button with a question stays a follow-up
  const kids = renderUi({ type: "Lab", title: "Orbit", draw: "lab.dot(w/2,h/2,v.r)", children: [{ type: "Slider", label: "Radius", min: 2, max: 20, value: 8 }, { type: "Button", label: "Kick", name: "kick" }, { type: "Alert", title: "Note", text: "Drag to aim" }] });
  assert.match(kids, /data-k="radius"[^>]*type="range"|type="range" data-k="radius"/);
  assert.match(kids, /data-act="kick"/);
  assert.match(kids, /nxk-lab-body[\s\S]*Drag to aim/);
  // a closing tag inside the code cannot end the script early
  assert.ok(!renderUi({ type: "Lab", title: "x", draw: "var s='</script><b>'" }).includes("</script><b>"));
  // no code and no markup: dropped, not an empty frame
  assert.equal(renderUi({ type: "Lab", title: "Empty" }), "");
  assert.match(UIKIT_RUNTIME, /NXK_LAB/);
});

test("kit text marks a value with its meaning", async () => {
  const { renderUi } = await import("../dist/uikit/index.js");
  const html = renderUi(["Text", "Revenue :good[+12%] and churn :bad[-4%]"]);
  assert.match(html, /<b class="nxk-tone" data-tone="good">\+12%<\/b>/);
  assert.match(html, /<b class="nxk-tone" data-tone="bad">-4%<\/b>/);
});
