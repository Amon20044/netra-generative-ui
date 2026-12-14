// Scores the live answers from live.mjs: tokens (tiktoken gpt-5, as OpenUI's benchmark), timing, validity with each
// format's own parser, rendering (Netra), and whether the answer contains what the prompt asked for.
// The checklist for each prompt is taken word for word from OpenUI's prompt text (see PROMPTS in live.mjs).
import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { encoding_for_model } from "tiktoken";
import { createParser } from "@openuidev/react-lang";

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = join(HERE, "../../packages/netra-engine");
const ui = await import(join(PKG, "dist/uikit/index.js"));
// Netra is read the way the app reads it: parseFlow splits the blocks, parseBlockJson recovers each body (server/createFlowStream).
const { parseFlow } = await import(join(PKG, "dist/parser/index.js"));
const { parseBlockJson } = await import(join(PKG, "dist/server/createFlowStream.js"));
const MODEL = process.argv[2] ?? "deepseek-v4.1-flash";
// OPENUI_LIVE_RAW points at raw answers kept elsewhere (they are not published), e.g. a private copy of live/raw.
const RAW = join(process.env.OPENUI_LIVE_RAW || join(HERE, "live/raw"), MODEL.replace(/[^a-zA-Z0-9.-]+/g, "_"));
const enc = encoding_for_model("gpt-5");
const parser = createParser(JSON.parse(readFileSync(join(HERE, "vendor/schema.json"), "utf8")));
const FORMATS = ["openui", "netra-ui", "netra"];
const IDS = ["simple-table", "chart-with-data", "contact-form", "dashboard", "pricing-page", "settings-panel", "e-commerce-product"];

// What each prompt asks for. kinds: table bar pie line tabs select radio textarea switch image button metric
const NEED = {
  "simple-table": [["table"], ["rows>=5"], ["text", "Name"], ["text", "Department"], ["text", "Salary"], ["text", "YoY"]],
  "chart-with-data": [["metric"], ["text", "Total Revenue"], ["bar"], ["labels>=6"]],
  "contact-form": [["text", "Name"], ["text", "Email"], ["text", "Phone"], ["select"], ["text", "Subject"], ["textarea"], ["text", "Message"], ["text", "Submit"], ["text", "Cancel"]],
  dashboard: [["heading"], ["bar"], ["pie"], ["table"], ["line"], ["text", "MRR"], ["text", "ARR"]],
  "pricing-page": [["text", "Basic"], ["text", "Pro"], ["text", "Enterprise"], ["table"]],
  "settings-panel": [["tabs"], ["text", "Profile"], ["text", "Security"], ["text", "Notifications"], ["text", "name"], ["text", "avatar"], ["switch"], ["text", "2FA|two-factor|two factor"]],
  "e-commerce-product": [["image"], ["heading"], ["text", "\\$\\d"], ["select"], ["radio"], ["text", "Add to Cart"]],
};

/** Facts about an OpenUI answer, from its parsed AST. */
function openuiFacts(text) {
  const r = parser.parse(text);
  const f = { kinds: new Set(), strings: [], rows: 0, labels: 0 };
  const walk = (n) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== "object") { if (typeof n === "string" || typeof n === "number") f.strings.push(String(n)); return; }
    if (n.type === "element") {
      const p = n.props ?? {};
      const k = { Table: "table", BarChart: "bar", PieChart: "pie", LineChart: "line", AreaChart: "line", Tabs: "tabs", Select: "select", RadioGroup: "radio", TextArea: "textarea", SwitchItem: "switch", SwitchGroup: "switch", ImageGallery: "image", Image: "image", Button: "button", CardHeader: "heading" }[n.typeName];
      if (k) f.kinds.add(k);
      if (n.typeName === "TextContent" && /large/.test(p.size ?? "")) f.kinds.add("heading");
      if (n.typeName === "Table") f.rows = Math.max(f.rows, (p.rows ?? []).length);
      if (/Chart$/.test(n.typeName)) f.labels = Math.max(f.labels, (p.labels ?? []).length);
    }
    for (const v of Object.values(n.props ?? n)) walk(v);
  };
  walk(r.root);
  const str = f.strings.join(" ");
  if (/total revenue/i.test(str) && /\$[\d,.]+/.test(str)) f.kinds.add("metric");
  const errors = r.meta?.errors ?? [];
  return { valid: !!r.root && !r.meta?.incomplete && errors.length === 0, issues: errors.map((e) => String(e.message ?? e.code ?? e).slice(0, 120)), facts: f };
}

/**
 * Facts about a Netra answer: every <netra-ui> block. Component tuples get the strict signature check and are rendered.
 * Named-layout objects (use="...") are read and rendered but have no schema to check, and HTML blocks are read as HTML
 * and not drawn here, so an answer with either kind gets valid null or rendered null rather than a weaker pass.
 */
function netraFacts(text) {
  const f = { kinds: new Set(), strings: [], rows: 0, labels: 0 };
  const issues = [];
  let blocks = 0, rendered = 0, schema = 0, unread = 0;
  for (const seg of parseFlow(text)) {
    if (seg.type === "text") continue;
    blocks++;
    const body = String(seg.content ?? "").trim();
    if (/^[[{]/.test(body)) {
      const value = parseBlockJson(body);
      if (value === undefined) { issues.push("JSON could not be recovered"); continue; }
      if (Array.isArray(value)) {
        schema++;
        const c = ui.checkUiTuples(value, ui.UI_SIGNATURE_SET);
        issues.push(...c.issues.map((x) => `${x.cls} ${x.path}: ${x.detail}`));
      }
      const tree = ui.normalizeUi(value);
      // An object no component reads is a template's own data (follow-up chips, a quiz): read by its template, not drawn here.
      if (!tree) { if (Array.isArray(value)) issues.push("block did not normalise"); else unread++; continue; }
      const html = ui.renderUi(value);
      if (html) rendered++;
      const walk = (n) => {
        if (Array.isArray(n)) return n.forEach(walk);
        if (!n || typeof n !== "object") { if (typeof n === "string" || typeof n === "number") f.strings.push(String(n)); return; }
        const t = n.type;
        if (t === "Table") { f.kinds.add("table"); f.rows = Math.max(f.rows, (n.rows ?? []).length); }
        if (t === "Chart") { const k = String(n.kind); f.kinds.add(/pie|donut/.test(k) ? "pie" : /line|area/.test(k) ? "line" : "bar"); f.labels = Math.max(f.labels, (n.labels ?? []).length); }
        if (t === "Tabs") f.kinds.add("tabs");
        if (t === "Select") f.kinds.add("select");
        if (t === "RadioGroup") f.kinds.add("radio");
        if (t === "Textarea") f.kinds.add("textarea");
        if (t === "Switch") f.kinds.add("switch");
        if (t === "Image" || t === "Carousel") f.kinds.add("image");
        if (t === "Button" || t === "ButtonGroup") f.kinds.add("button");
        if (t === "Stat") f.kinds.add("metric");
        if (t === "Heading" || (t === "Card" && n.title) || (t === "Section" && n.title)) f.kinds.add("heading");
        if (t === "Form") {
          f.kinds.add("button");
          for (const fd of n.fields ?? []) { const k = String(Array.isArray(fd) ? fd[2] : fd?.kind ?? ""); if (k === "select") f.kinds.add("select"); if (k === "radio") f.kinds.add("radio"); if (k === "textarea") f.kinds.add("textarea"); if (k === "switch" || k === "toggle") f.kinds.add("switch"); }
        }
        for (const v of Object.values(n)) walk(v);
      };
      walk(tree);
    } else {
      // A hand-written HTML block: read for the checklist, not drawn here.
      unread++;
      const h = body.replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<script[\s\S]*?<\/script>/g, " ");
      if (/<table/i.test(h)) { f.kinds.add("table"); f.rows = Math.max(f.rows, (h.match(/<tr/gi) ?? []).length - 1); }
      if (/<select/i.test(h)) f.kinds.add("select");
      if (/type="radio"|role="radio"/i.test(h)) f.kinds.add("radio");
      if (/<textarea/i.test(h)) f.kinds.add("textarea");
      if (/role="switch"|type="checkbox"/i.test(h)) f.kinds.add("switch");
      if (/<img/i.test(h)) f.kinds.add("image");
      if (/<button/i.test(h)) f.kinds.add("button");
      if (/role="tab"|tablist/i.test(h)) f.kinds.add("tabs");
      if (/<h[1-3]/i.test(h)) f.kinds.add("heading");
      f.strings.push(h.replace(/<[^>]+>/g, " "), body);
      // Charts drawn by hand cannot be typed from markup; a script that names the kind counts.
      if (/bar/i.test(body) && /<svg|<canvas/i.test(body)) f.kinds.add("bar");
      if (/pie|donut|arc/i.test(body) && /<svg|<canvas/i.test(body)) f.kinds.add("pie");
      if (/polyline|line chart|lineTo|<path/i.test(body) && /<svg|<canvas/i.test(body)) f.kinds.add("line");
    }
  }
  if (!blocks) issues.push("no <netra-ui> block");
  const str = f.strings.join(" ");
  if (/total revenue/i.test(str) && /\$[\d,.]+/.test(str)) f.kinds.add("metric");
  const valid = !blocks ? false : issues.length ? false : schema === blocks ? true : null;
  return { valid, rendered: !blocks ? false : unread ? null : rendered === blocks, issues, facts: f, ...(valid === null ? { note: "HTML or named-layout bodies: no schema to check them against" } : {}) };
}

function meets(facts, need) {
  const str = facts.strings.join(" ");
  return need.map(([k, v]) => {
    if (k === "text") return new RegExp(v, "i").test(str);
    if (k === "rows>=5") return facts.rows >= 5;
    if (k === "labels>=6") return facts.labels >= 6;
    return facts.kinds.has(k);
  });
}

const rows = [];
for (const id of IDS) for (const format of FORMATS) {
  const file = join(RAW, `${format}__${id}.json`);
  if (!existsSync(file)) continue;
  const r = JSON.parse(readFileSync(file, "utf8"));
  const out = r.output ?? "";
  const ev = format === "openui" ? openuiFacts(out) : netraFacts(out);
  const got = meets(ev.facts, NEED[id]);
  rows.push({
    format, id, status: r.status, ttftMs: Math.round(r.ttftMs ?? 0), totalMs: Math.round(r.totalMs ?? 0),
    tokens: enc.encode(out).length, providerTokens: r.usage?.completion_tokens ?? null, costUsd: r.usage?.cost ?? null,
    valid: ev.valid, rendered: format === "openui" ? null : ev.rendered, issues: ev.issues.slice(0, 6), ...(ev.note ? { note: ev.note } : {}),
    asked: NEED[id].length, met: got.filter(Boolean).length, missing: NEED[id].filter((_, i) => !got[i]).map((x) => x.join(":")),
  });
}
enc.free();
// The raw answers are kept out of the public repository. Without them there is nothing to score, so the committed
// results are left as they are instead of being replaced by an empty table.
if (!rows.length) {
  console.error(`no raw answers in ${RAW}: run live.mjs --live first. results/live.json and live.md were not changed.`);
  process.exit(1);
}

const by = (f) => rows.filter((r) => r.format === f);
const med = (xs) => { const a = [...xs].sort((x, y) => x - y); return a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : 0; };
const name = { openui: "OpenUI Lang (official prompt)", "netra-ui": "Netra (component prompt)", netra: "Netra (chat prompt)" };
// A share over the answers a check applied to. Unchecked answers (null) are named, never counted as passes or failures.
const tally = (b, k, unchecked) => { const c = b.filter((r) => r[k] != null); const hit = c.filter((r) => r[k] === true).length; return !c.length ? `not checked (${unchecked})` : `${hit}/${c.length}${c.length < b.length ? ` (${b.length - c.length} not checked: ${unchecked})` : ""}`; };
let md = `# Live: OpenUI's seven prompts on ${MODEL}\n\nOne call per prompt and format, temperature 0, reasoning off (Netra's automatic thinking chose Instant for all seven). Tokens counted with tiktoken gpt-5 on the raw answer.\n\n`;
md += `| Format | Valid | Rendered | Asked-for items present | Output tokens (total) | Median first token | Median total time |\n|---|---|---|---|---:|---:|---:|\n`;
for (const f of FORMATS) {
  const b = by(f); if (!b.length) continue;
  const asked = b.reduce((a, r) => a + r.asked, 0), met = b.reduce((a, r) => a + r.met, 0);
  md += `| ${name[f]} | ${tally(b, "valid", "HTML or template blocks, no schema")} | ${f === "openui" ? "not rendered here" : tally(b, "rendered", "HTML or template blocks, not drawn here")} | ${met}/${asked} (${(met / asked * 100).toFixed(0)}%) | ${b.reduce((a, r) => a + r.tokens, 0).toLocaleString("en-US")} | ${(med(b.map((r) => r.ttftMs)) / 1000).toFixed(1)} s | ${(med(b.map((r) => r.totalMs)) / 1000).toFixed(1)} s |\n`;
}
md += `\n## Per prompt (output tokens, asked-for items)\n\n| Prompt | ${FORMATS.map((f) => name[f]).join(" | ")} |\n|---|${FORMATS.map(() => "---").join("|")}|\n`;
for (const id of IDS) md += `| ${id} | ${FORMATS.map((f) => { const r = rows.find((x) => x.format === f && x.id === id); return r ? `${r.tokens} tok, ${r.met}/${r.asked}${r.valid === false ? ", invalid" : ""}` : "n/a"; }).join(" | ")} |\n`;
const miss = rows.filter((r) => r.missing.length || r.issues.length);
if (miss.length) md += `\n## What was missing or invalid\n\n${miss.map((r) => `- ${name[r.format]}, ${r.id}: ${r.missing.length ? `missing ${r.missing.join(", ")}` : ""}${r.missing.length && r.issues.length ? "; " : ""}${r.issues.length ? `issues ${r.issues.join("; ")}` : ""}`).join("\n")}\n`;
mkdirSync(join(HERE, "results"), { recursive: true });
writeFileSync(join(HERE, "results/live.json"), JSON.stringify({ generatedAt: new Date().toISOString(), model: MODEL, rows }, null, 2));
writeFileSync(join(HERE, "results/live.md"), md);
console.log(md);
