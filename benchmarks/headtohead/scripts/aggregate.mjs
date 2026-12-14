// Pure aggregation: raw/*.json + results/evaluation.json + results/offline-packages.json -> results/latest.json and
// results/summary.md. No key, no competitor imports. Re-runnable: the output is a function of the inputs only.
//   node benchmarks/headtohead/scripts/aggregate.mjs
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { RAW, RESULTS, LIVE_FORMATS, MODELS, PROMPT_IDS } from "./common.mjs";

export const SCHEMA_VERSION = 1;

export function median(xs) {
  const v = xs.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
export function minMax(xs) {
  const v = xs.filter((x) => typeof x === "number" && Number.isFinite(x));
  return v.length ? { min: Math.min(...v), max: Math.max(...v), median: median(v), n: v.length } : { min: null, max: null, median: null, n: 0 };
}

/** One record per format x model x prompt. `evalRows` and `renderRows` are keyed by file name. */
export function buildRecords(raws, evalRows, renderRows = {}) {
  const evalByKey = new Map(evalRows.map((e) => [`${e.format}|${e.model}|${e.promptId}`, e]));
  return raws.map((r) => {
    const e = evalByKey.get(`${r.format}|${r.model}|${r.promptId}`) ?? null;
    const u = r.usage ?? {};
    const completion = u.completion ?? null;
    const window = r.timing?.totalMs != null && r.timing?.firstTokenMs != null ? (r.timing.totalMs - r.timing.firstTokenMs) / 1000 : null;
    const rendered = renderRows[`${r.format}|${r.model}|${r.promptId}`] ?? null;
    const machine = r.machine ?? null;
    return {
      format: r.format, model: r.model, promptId: r.promptId,
      status: r.status, error: r.error ?? null, attempts: r.attempts,
      ttftMs: r.timing?.firstTokenMs ?? null,
      firstRenderableMs: e?.streaming?.firstRenderableMs ?? null,
      totalMs: r.timing?.totalMs ?? null,
      outputTokens: completion,
      outputTokensSource: completion === null ? null : (u.source ?? null),
      inputTokens: u.prompt ?? null,
      reasoningTokens: u.reasoning ?? null,
      tokensPerSec: completion !== null && window ? { value: completion / window, source: "provider" } : { value: null, reason: "no provider usage or no content streamed" },
      costUsd: u.costUsd ?? null,
      costSource: u.costUsd !== null && u.costUsd !== undefined ? "provider usage.opencode.list_cost (OpenCode Go list price)" : "null: provider sent no cost for this call",
      outputChars: r.outputChars ?? 0,
      validity: e ? { valid: e.validity?.valid ?? null, reason: e.validity?.reason ?? null, ...(e.validity && "readable" in e.validity ? { readable: e.validity.readable } : {}) } : null,
      renderablePrefixFraction: e && e.streaming?.prefixes ? e.streaming.renderablePrefixes / e.streaming.prefixes : null,
      parse: e?.parse?.runs ? { p50Ms: e.parse.p50Ms, p95Ms: e.parse.p95Ms, runs: e.parse.runs, takenUnderLoad: e.parse.takenUnderLoad } : null,
      render: rendered,
      machine: machine ? { loadavgBefore: machine.before.loadavg, cpus: machine.before.cpus, freeMemBefore: machine.before.freeMemBytes, loadavgAfter: machine.after.loadavg, underLoad: machine.underLoad } : { note: "not recorded: run before load instrumentation" },
    };
  });
}

/** Medians with min-max over the 8 prompts (n is small: no significance claims). */
export function summarize(records) {
  const groups = {};
  for (const rec of records) {
    const k = `${rec.format}|${rec.model}`;
    (groups[k] ??= []).push(rec);
  }
  return Object.entries(groups).map(([k, rs]) => {
    const [format, model] = k.split("|");
    const pick = (f) => rs.map(f);
    return {
      format, model, n: rs.length, ok: rs.filter((r) => r.status === "ok").length,
      ttftMs: minMax(pick((r) => r.ttftMs)), firstRenderableMs: minMax(pick((r) => r.firstRenderableMs)),
      totalMs: minMax(pick((r) => r.totalMs)), outputTokens: minMax(pick((r) => r.outputTokens)),
      tokensPerSec: minMax(pick((r) => r.tokensPerSec.value)),
      validCount: rs.filter((r) => r.validity?.valid === true).length,
      validDenom: rs.filter((r) => r.validity?.valid !== null && r.validity).length,
      validNote: rs.find((r) => r.validity?.valid === null)?.validity?.reason ?? null,
    };
  });
}

export function loadInputs() {
  const raws = readdirSync(RAW).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(join(RAW, f), "utf8")))
    .filter((r) => LIVE_FORMATS.includes(r.format));
  const evalPath = join(RESULTS, "evaluation.json");
  const evalRows = existsSync(evalPath) ? JSON.parse(readFileSync(evalPath, "utf8")).rows : [];
  const renderPath = join(RESULTS, "render.json");
  const renderRows = existsSync(renderPath) ? Object.fromEntries(JSON.parse(readFileSync(renderPath, "utf8")).rows.map((x) => [x.key, x])) : {};
  return { raws, evalRows, renderRows };
}

const fmt = (v, d = 0) => (v === null || v === undefined ? "n/a" : Number(v).toLocaleString("en-US", { maximumFractionDigits: d }));
const rng = (m, d = 0) => (m.n ? `${fmt(m.median, d)} [${fmt(m.min, d)}-${fmt(m.max, d)}]` : "n/a");

export function renderSummary(records, groups, generatedAt, extra = {}) {
  const lines = [];
  lines.push(`# Head-to-head live results (generated ${generatedAt})`, "");
  lines.push(`n = ${records.length} live records: ${LIVE_FORMATS.length} formats x ${MODELS.length} models x ${PROMPT_IDS.length} prompts, one run each. Cells show the median with [min-max] over the prompts of that group (n = ${PROMPT_IDS.length}). Small n: no significance claims.`, "");
  lines.push("## Per format and model", "", "| format | model | ok/n | valid (framework validator) | TTFT ms | first renderable ms | total ms | output tokens | tokens/s |", "|---|---|---|---|---|---|---|---|---|");
  for (const g of groups) {
    lines.push(`| ${g.format} | ${g.model} | ${g.ok}/${g.n} | ${g.validDenom ? `${g.validCount}/${g.validDenom}` : `n/a (${g.validNote ?? "no framework validator"})`} | ${rng(g.ttftMs)} | ${g.firstRenderableMs.n ? rng(g.firstRenderableMs) : "n/a"} | ${rng(g.totalMs)} | ${rng(g.outputTokens)} | ${rng(g.tokensPerSec, 1)} |`);
  }
  lines.push("", "## Streaming and validity (per format)", "", "| format | records | renderable prefixes, median share [min-max] | parse ops/s (median of per-record p50) | render ok (Chrome, 360 px) |", "|---|---|---|---|---|");
  for (const f of LIVE_FORMATS) {
    const rs = records.filter((r) => r.format === f);
    const share = minMax(rs.map((r) => r.renderablePrefixFraction));
    const p50 = rs.map((r) => r.parse?.p50Ms).filter((x) => typeof x === "number");
    const underLoad = rs.some((r) => r.parse?.takenUnderLoad);
    const opsS = p50.length && median(p50) > 0 ? `${fmt(1000 / median(p50), 0)}${underLoad ? " (taken under load)" : ""}` : "n/a (no framework validator)";
    const rend = (extra.render ?? []).filter((x) => x.key.startsWith(f + "|"));
    const ok = rend.filter((x) => x.rendered === true).length;
    const shareCell = share.n ? `${(100 * share.median).toFixed(0)}% [${(100 * share.min).toFixed(0)}-${(100 * share.max).toFixed(0)}]` : "n/a";
    const renderCell = rend.length ? `${ok}/${rend.length}` : "not run";
    lines.push(`| ${f} | ${rs.length} | ${shareCell} | ${opsS} | ${renderCell} |`);
  }
  const loads = records.map((r) => r.machine && Array.isArray(r.machine.loadavgBefore) ? r.machine.loadavgBefore[0] : r.machine?.loadavgBefore).filter((x) => typeof x === "number");
  const cpus = records.find((r) => r.machine?.cpus)?.machine.cpus;
  const loadText = loads.length ? `a 1-minute load average of ${Math.min(...loads).toFixed(1)} to ${Math.max(...loads).toFixed(1)}${cpus ? ` on ${cpus} cores` : ""} (measured before each call, ${loads.length} of ${records.length} records)` : "an unrecorded load";
  lines.push("", "## Caveats", `- Timings are network timings from one machine under ${loadText}. They are not comparable across runs.`, "- Renderable-partial and validity are defined per framework (see README). The HTML control has no framework validator (null).", "- Costs: null where the provider sent no list cost.");
  return lines.join("\n") + "\n";
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const { raws, evalRows, renderRows } = loadInputs();
  const records = buildRecords(raws, evalRows, renderRows);
  const groups = summarize(records);
  const generatedAt = new Date().toISOString();
  const offline = existsSync(join(RESULTS, "offline-packages.json")) ? JSON.parse(readFileSync(join(RESULTS, "offline-packages.json"), "utf8")) : null;
  writeFileSync(join(RESULTS, "latest.json"), JSON.stringify({ schemaVersion: SCHEMA_VERSION, generatedAt, recordKey: "format|model|promptId", records, groups, offline }, null, 2) + "\n");
  writeFileSync(join(RESULTS, "summary.md"), renderSummary(records, groups, generatedAt, { render: Object.values(renderRows) }));
  console.log(`aggregated ${records.length} records into results/latest.json`);
}
