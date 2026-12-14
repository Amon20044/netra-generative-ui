// Deterministic SVG charts from results/latest.json. No randomness, no timestamps in the SVG, explicit white background,
// zero-based value axes, n stated in each caption. Pure function of the input JSON.
//   node benchmarks/headtohead/scripts/charts.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { RESULTS, ROOT } from "./common.mjs";
import { median } from "./aggregate.mjs";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** bars: [{label, value (number|null), lo?, hi?, note?}]. Zero-based. Returns SVG text. */
export function barChart({ title, caption, unit, bars, max }) {
  const W = 760, H = 300, L = 200, R = 120, T = 56, B = 56;
  const plotW = W - L - R, rowH = Math.min(34, (H - T - B) / Math.max(1, bars.length));
  const top = Math.max(max ?? 0, ...bars.map((b) => (b.hi ?? b.value ?? 0)), 1) * 1.1;
  const scale = (v) => (v / top) * plotW;
  const rows = bars.map((b, i) => {
    const y = T + i * rowH + 4, bh = rowH - 12;
    const v = b.value;
    const w = v === null ? 0 : scale(v);
    const labelX = L + scale(Math.max(v ?? 0, b.hi ?? v ?? 0)) + 6;
    const bar = v === null
      ? `<text x="${L + 6}" y="${y + bh / 2 + 4}" font-size="12" fill="#57606a">n/a: ${esc(b.note ?? "not measured")}</text>`
      : `<rect x="${L}" y="${y}" width="${w.toFixed(1)}" height="${bh}" fill="#3b6fb6"/>` +
        (b.lo !== undefined && b.hi !== undefined ? `<line x1="${(L + scale(b.lo)).toFixed(1)}" x2="${(L + scale(b.hi)).toFixed(1)}" y1="${y + bh / 2}" y2="${y + bh / 2}" stroke="#1f2328" stroke-width="1.5"/>` : "") +
        `<text x="${labelX.toFixed(1)}" y="${y + bh / 2 + 4}" font-size="12" fill="#1f2328">${esc(b.valueLabel ?? String(Math.round(v * 10) / 10))}</text>`;
    return `<text x="${L - 8}" y="${y + bh / 2 + 4}" font-size="12" text-anchor="end" fill="#1f2328">${esc(b.label)}</text>${bar}`;
  }).join("\n");
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const x = L + f * plotW;
    return `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${T - 6}" y2="${H - B + 6}" stroke="#d0d7de" stroke-width="1"/><text x="${x.toFixed(1)}" y="${H - B + 22}" font-size="11" text-anchor="middle" fill="#57606a">${esc(fmtTick(top * f, unit))}</text>`;
  }).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">
<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>
<text x="16" y="24" font-size="15" font-weight="600" fill="#1f2328">${esc(title)}</text>
<text x="16" y="42" font-size="11" fill="#57606a">${esc(caption)}</text>
${ticks}
${rows}
<text x="${L + plotW / 2}" y="${H - 8}" font-size="11" text-anchor="middle" fill="#57606a">${esc(unit)} (axis starts at 0)</text>
</svg>
`;
}
const fmtTick = (v, unit) => (unit.includes("%") ? `${Math.round(v)}%` : Math.round(v).toLocaleString("en-US"));

export function buildCharts(latest) {
  const recs = latest.records;
  const byFormat = (f) => recs.filter((r) => r.format === f);
  const labels = { "netra-flow": "Netra flow HTML", "netra-ui": "Netra component prompt", "jsonrender-shadcn": "json-render (shadcn)", "openui-lang": "OpenUI Lang", "html-control": "Plain HTML (control)" };
  const formats = Object.keys(labels);
  const charts = {};

  // 1. validity by framework validator (controls have none)
  const v = formats.filter((f) => f !== "html-control").map((f) => {
    const rs = byFormat(f);
    const valid = rs.filter((r) => r.validity?.valid === true).length;
    const denom = rs.filter((r) => r.validity && r.validity.valid !== null).length;
    return { label: `${labels[f]} (n=${denom})`, value: denom ? (100 * valid) / denom : null, valueLabel: denom ? `${valid}/${denom}` : null, note: "no records" };
  });
  charts["validity.svg"] = barChart({ title: "Framework validator passes", caption: `Share of live outputs passing each framework's own validator. Pooled over ${PROMPT_IDS_N()} prompts x 3 models. Control has no validator, so it is not shown.`, unit: "% valid", bars: v, max: 100 });

  // 2. median output tokens per format (provider-reported); range = min..max over records
  const tok = formats.map((f) => {
    const xs = byFormat(f).map((r) => r.outputTokens).filter((x) => typeof x === "number");
    return { label: `${labels[f]} (n=${xs.length})`, value: xs.length ? median(xs) : null, lo: xs.length ? Math.min(...xs) : undefined, hi: xs.length ? Math.max(...xs) : undefined, valueLabel: xs.length ? `${Math.round(median(xs)).toLocaleString("en-US")} [${Math.min(...xs).toLocaleString("en-US")}-${Math.max(...xs).toLocaleString("en-US")}]` : null, note: "no provider usage" };
  });
  charts["output-tokens.svg"] = barChart({ title: "Output tokens (provider-reported), median", caption: "Median over all records of each format (3 models x 8 prompts); whisker = min to max. Same max_tokens (12,000) for all.", unit: "output tokens", bars: tok, max: 12000 });

  // 3. time to first renderable element (ms), from recorded chunk times. Not CPU timing: network timing under load.
  const fr = formats.filter((f) => f !== "html-control").map((f) => {
    const xs = byFormat(f).map((r) => r.firstRenderableMs).filter((x) => typeof x === "number");
    return { label: `${labels[f]} (n=${xs.length})`, value: xs.length ? median(xs) : null, lo: xs.length ? Math.min(...xs) : undefined, hi: xs.length ? Math.max(...xs) : undefined, valueLabel: xs.length ? `${Math.round(median(xs)).toLocaleString("en-US")} ms` : null, note: "never renderable" };
  });
  charts["first-renderable.svg"] = barChart({ title: "Time to first renderable element, median", caption: "Network timing on one machine: treat as indicative only. Whisker = min to max.", unit: "ms from request", bars: fr });

  return charts;
}
const PROMPT_IDS_N = () => 8;

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const latest = JSON.parse(readFileSync(join(RESULTS, "latest.json"), "utf8"));
  const dir = process.env.H2H_RUN ? join(RESULTS, "..", "charts") : join(ROOT, "charts");
  mkdirSync(dir, { recursive: true });
  const charts = buildCharts(latest);
  for (const [name, svg] of Object.entries(charts)) writeFileSync(join(dir, name), svg);
  console.log(`wrote ${Object.keys(charts).length} charts to ${dir}`);
}
