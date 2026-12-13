// Offline evaluation of the recorded live outputs. Imports competitor packages: run with the key stripped.
//   env -u OPENCODE_API_KEY node benchmarks/headtohead/scripts/evaluate.mjs
// Reads raw/*.json (written by live.mjs) and writes results/evaluation.json with, per record:
//   validity   the framework's OWN validator on the final output (null + reason where there is none)
//   streaming  per chunk prefix: is there a renderable partial? time to first renderable (from the recorded chunk times)
//   parse      validator timing over repeated runs (ms per run; ops/s per format is aggregated in aggregate.mjs)
// Renderable partial (defined per framework; the test is what the framework's own streaming parser exposes):
//   netra-flow        an open <netra-ui> block whose body so far holds a complete HTML start tag (not style/script)
//                     or a balanced JSON object (use="compare" etc. blocks are JSON)
//   jsonrender        the SpecStream compiler's result has a root key that names an element with a string type
//   openui-lang       the streaming parser's ParseResult has a non-null root
//   html-control      no framework parser exists; approximated by a complete start tag of a common block element in the
//                     text so far (approximation, flagged as such)
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { RAW, RESULTS, SANDBOX, REPO, LIVE_FORMATS } from "./common.mjs";
import { machineSnapshot } from "./live.mjs";

const req = createRequire(join(SANDBOX, "package.json"));
const core = await import(req.resolve("@json-render/core"));
const jr = await import(req.resolve("@json-render/react"));
const shadcn = await import(req.resolve("@json-render/shadcn"));
const oui = await import(req.resolve("@openuidev/react-ui/genui-lib"));
const ouiRL = await import(req.resolve("@openuidev/react-lang"));
const flowParser = await import(pathToFileURL(join(REPO, "packages/netra-engine/dist/artifacts/flowParser.js")).href);

export const jrCatalog = core.defineCatalog(jr.schema, { components: shadcn.shadcnComponentDefinitions, actions: {} });
export const ouiLib = oui.openuiLibrary;
const ouiSchema = ouiLib.toJSONSchema();
const HTML_START = /<[a-zA-Z][^>]*>/;
const BLOCK_START = /<(div|section|main|h1|h2|h3|p|table|body|form|button|ul|ol|li|header|nav|span|article|footer)\b[^>]*>/i;

/** Netra: validator = parseFlow; streaming = StreamingFlowParser. */
/** A ui block is usable when it is non-empty and, if it is a JSON component list (use="compare" etc.), the JSON parses. */
function uiBlockOk(content) {
  const t = content.trim();
  if (!t) return false;
  if (t.startsWith("{") || t.startsWith("[")) { try { JSON.parse(t); return true; } catch { return false; } }
  return true;
}
export function netraValidity(output) {
  const segs = flowParser.parseFlow(output);
  const ui = segs.filter((s) => s.type === "ui");
  const valid = ui.some((s) => uiBlockOk(s.content));
  return { valid, reason: valid ? null : (ui.length ? "<netra-ui> JSON does not parse" : "no <netra-ui> block"), uiBlocks: ui.length, segments: segs.length };
}
/** True once the block body holds a complete HTML start tag (not style/script) or a balanced top-level JSON object. */
export function netraBodyRenderable(body) {
  if (/<(?!style|script)[a-zA-Z][^>]*>/.test(body)) return true;
  const t = body.trimStart();
  if (!t.startsWith("{")) return false;
  let depth = 0, inStr = false, esc = false;
  for (const ch of t) {
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true; else if (ch === "{") depth++; else if (ch === "}") { depth--; if (depth === 0) return true; }
  }
  return false;
}
export function netraStream(output, chunks) {
  const p = new flowParser.StreamingFlowParser();
  let uiBody = "", inUi = false, prev = 0, renderable = [];
  for (const c of chunks) {
    const delta = output.slice(prev, c.len); prev = c.len;
    for (const ev of p.feed(delta)) {
      if (ev.kind === "open") { inUi = ev.block === "ui"; uiBody = ""; }
      else if (ev.kind === "body" && inUi) uiBody += ev.delta;
      else if (ev.kind === "close") inUi = false;
    }
    renderable.push(inUi && netraBodyRenderable(uiBody));
  }
  return renderable;
}

/** json-render: validator = compileSpecStream + catalog.validate. */
export function jrValidity(output) {
  let spec;
  try { spec = core.compileSpecStream(output); } catch (e) { return { valid: false, reason: `compile threw: ${String(e?.message ?? e).slice(0, 120)}` }; }
  const r = jrCatalog.validate(spec);
  return { valid: !!r.success, reason: r.success ? null : (r.error?.issues?.[0]?.message ?? "catalog validation failed").slice(0, 160), root: typeof spec.root === "string" };
}
export function jrStream(output, chunks) {
  const comp = core.createSpecStreamCompiler();
  let prev = 0; const renderable = [];
  for (const c of chunks) {
    const delta = output.slice(prev, c.len); prev = c.len;
    const { result } = comp.push(delta);
    const root = result.root;
    renderable.push(typeof root === "string" && result.elements && typeof result.elements[root]?.type === "string");
  }
  return renderable;
}

/** OpenUI: validator = createParser(library schema).parse; valid = root present, no prop errors, not incomplete. */
export function ouiValidity(output) {
  const parser = ouiRL.createParser(ouiSchema);
  const r = parser.parse(output);
  const errs = r.meta.errors.length;
  const valid = r.root !== null && errs === 0 && !r.meta.incomplete && r.meta.statementCount > 0;
  const reason = valid ? null : r.root === null ? "no root" : errs ? `${errs} prop errors` : r.meta.incomplete ? "incomplete input" : "no statements";
  return { valid, reason, statements: r.meta.statementCount, propErrors: errs, unresolved: r.meta.unresolved.length, orphaned: r.meta.orphaned.length, incomplete: r.meta.incomplete };
}
export function ouiStream(output, chunks) {
  const sp = ouiRL.createStreamingParser(ouiSchema);
  let prev = 0; const renderable = [];
  for (const c of chunks) {
    const delta = output.slice(prev, c.len); prev = c.len;
    const r = sp.push(delta, false);
    renderable.push(r.root !== null);
  }
  return renderable;
}

/** Control: no framework validator. Compliance indicators only. */
export function htmlControlCompliance(output) {
  const fence = /```(?:html)?\s*\n([\s\S]*?)(?:```|$)/i.exec(output);
  const body = fence ? fence[1] : output;
  return { hasFence: !!fence, preamble: fence ? output.slice(0, fence.index).trim().length > 0 : false, hasHtmlTag: HTML_START.test(body), validator: null, reason: "no framework parser; HTML is checked by rendering only" };
}
export function htmlControlStream(output, chunks) {
  let prev = 0; const renderable = [];
  for (const c of chunks) { prev = c.len; renderable.push(BLOCK_START.test(output.slice(0, c.len))); }
  return renderable;
}

function timeRuns(fn, runs = 20) {
  const ms = [];
  for (let i = 0; i < runs; i++) { const t = performance.now(); fn(); ms.push(performance.now() - t); }
  return ms;
}
const sortNum = (a) => [...a].sort((x, y) => x - y);
export const pct = (a, p) => { const s = sortNum(a); if (!s.length) return null; const r = (p / 100) * (s.length - 1); const lo = Math.floor(r), hi = Math.ceil(r); return s[lo] + (s[hi] - s[lo]) * (r - lo); };

export function evaluateRecord(rec) {
  const { format, output, chunks } = rec;
  const out = { format, model: rec.model, promptId: rec.promptId, status: rec.status, validity: null, streaming: null, parse: null };
  if (!output || !chunks?.length) return { ...out, validity: { valid: false, reason: `no output (${rec.status})` }, streaming: null };
  const v = { "netra-flow": netraValidity, "jsonrender-shadcn": jrValidity, "openui-lang": ouiValidity }[format];
  const s = { "netra-flow": netraStream, "jsonrender-shadcn": jrStream, "openui-lang": ouiStream, "html-control": htmlControlStream }[format];
  if (format === "html-control") out.validity = { ...htmlControlCompliance(output), valid: null };
  else out.validity = v(output);
  const renderable = s(output, chunks);
  const firstIdx = renderable.findIndex(Boolean);
  out.streaming = {
    prefixes: chunks.length,
    renderablePrefixes: renderable.filter(Boolean).length,
    firstRenderableMs: firstIdx >= 0 ? chunks[firstIdx].t : null,
    firstRenderableChars: firstIdx >= 0 ? chunks[firstIdx].len : null,
    method: format === "html-control" ? "approximation (common block tag)" : "framework streaming parser",
  };
  if (v) {
    const before = machineSnapshot();
    const ms = timeRuns(() => v(output));
    const after = machineSnapshot();
    const underLoad = before.loadavg[0] >= 2 * before.cpus || after.loadavg[0] >= 2 * after.cpus;
    out.parse = { runs: ms.length, p50Ms: pct(ms, 50), p95Ms: pct(ms, 95), meanMs: ms.reduce((a, b) => a + b, 0) / ms.length, takenUnderLoad: underLoad, machine: { before, after } };
  } else out.parse = { runs: 0, reason: "no framework validator" };
  return out;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const files = readdirSync(RAW).filter((f) => f.endsWith(".json")).sort();
  const rows = [];
  for (const f of files) {
    const rec = JSON.parse(readFileSync(join(RAW, f), "utf8"));
    if (!LIVE_FORMATS.includes(rec.format)) continue;
    rows.push({ file: f, ...evaluateRecord(rec) });
  }
  mkdirSync(RESULTS, { recursive: true });
  writeFileSync(join(RESULTS, "evaluation.json"), JSON.stringify({ generatedAt: new Date().toISOString(), rows }, null, 2) + "\n");
  console.log(`evaluated ${rows.length} records`);
}
