/**
 * Charts as plain SVG, drawn on the server: no chart library in the frame, crisp at any size, readable without scripts, themed by the
 * host tokens (series colours are CSS variables). Bars grow, lines draw in; hover shows exact values (native tooltips, upgraded by
 * the kit runtime to a styled one). Accepts the shapes models actually write and normalises them first.
 */

export type ChartKind = "bar" | "line" | "area" | "pie" | "donut" | "scatter" | "hbar" | "stacked";

export interface ChartSpec {
  kind: ChartKind;
  labels: string[];
  series: { name: string; values: number[] }[];
  points?: { x: number; y: number; label?: string }[];
  title?: string;
  unit?: string;
  prefix?: string;
  caption?: string;
  /** Axis titles for bar, line, area and stacked charts. */
  xLabel?: string;
  yLabel?: string;
  height?: number;
}

const KINDS: Record<string, ChartKind> = {
  bar: "bar", bars: "bar", column: "bar", columns: "bar", barchart: "bar", histogram: "bar",
  line: "line", lines: "line", linechart: "line", trend: "line", spline: "line",
  area: "area", areachart: "area",
  pie: "pie", piechart: "pie",
  donut: "donut", doughnut: "donut", ring: "donut", donutchart: "donut",
  scatter: "scatter", scatterplot: "scatter", bubble: "scatter", points: "scatter",
  hbar: "hbar", horizontal: "hbar", horizontalbar: "hbar", barh: "hbar", ranking: "hbar",
  stacked: "stacked", stackedbar: "stacked", stackedbars: "stacked", stack: "stacked",
};

const num = (v: unknown): number | undefined => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/[,\s$€£₹%]/g, "").replace(/[kK]$/, "e3").replace(/[mM]$/, "e6").replace(/[bB]$/, "e9"));
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
};
const str = (v: unknown, max = 60) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Untrusted chart props to a bounded spec, or null when there is nothing to draw. */
const CURRENCY_SIGN = /^(\$|€|£|¥|₹|₩|₽|₺|₦|R\$|A\$|C\$)$/;

export function normalizeChart(raw: Record<string, unknown>): ChartSpec | null {
  const kindRaw = str(raw.kind ?? raw.chart ?? raw.variant ?? raw.chartType ?? raw.type2 ?? "bar", 30).toLowerCase().replace(/[^a-z]/g, "");
  let kind: ChartKind = KINDS[kindRaw] ?? KINDS[kindRaw.replace(/chart$/, "")] ?? "bar";
  let labels: string[] = Array.isArray(raw.labels) ? raw.labels.slice(0, 200).map((l) => str(l)) : Array.isArray(raw.categories) ? raw.categories.slice(0, 200).map((l) => str(l)) : [];
  let series: ChartSpec["series"] = [];
  const points: NonNullable<ChartSpec["points"]> = [];
  const rawSeries = Array.isArray(raw.series) ? raw.series : Array.isArray(raw.datasets) ? raw.datasets : null;
  if (rawSeries) {
    for (const s of rawSeries.slice(0, 8)) {
      if (Array.isArray(s)) { series.push({ name: `Series ${series.length + 1}`, values: s.map((v) => num(v) ?? 0) }); continue; }
      const o = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
      const vals = Array.isArray(o.values) ? o.values : Array.isArray(o.data) ? o.data : [];
      series.push({ name: str(o.name ?? o.label ?? `Series ${series.length + 1}`), values: vals.slice(0, 200).map((v) => num(v) ?? 0) });
    }
  } else if (Array.isArray(raw.values)) {
    series.push({ name: str(raw.name ?? raw.title ?? "Value"), values: raw.values.slice(0, 200).map((v) => num(v) ?? 0) });
  } else if (Array.isArray(raw.data)) {
    const rows = raw.data.slice(0, 200).filter((r) => r && typeof r === "object") as Record<string, unknown>[];
    if (rows.length && (kind === "scatter" || (rows.every((r) => num(r.x) !== undefined && num(r.y) !== undefined) && !("label" in rows[0]!)))) {
      for (const r of rows) { const x = num(r.x), y = num(r.y); if (x !== undefined && y !== undefined) points.push({ x, y, ...(r.label ? { label: str(r.label) } : {}) }); }
      if (points.length) kind = kind === "line" || kind === "area" ? kind : "scatter";
    } else if (rows.length) {
      // [{label, value}] or recharts-style [{month:"Jan", sales: 3, cost: 2}]
      const first = rows[0]!;
      const xKey = typeof raw.x === "string" ? raw.x : ["label", "name", "x", "category", "month", "year", "date", "day", "key"].find((k) => k in first) ?? Object.keys(first).find((k) => num(first[k]) === undefined) ?? "label";
      const yKeys = Array.isArray(raw.y) ? raw.y.map(String) : typeof raw.y === "string" ? [raw.y] : Object.keys(first).filter((k) => k !== xKey && num(first[k]) !== undefined);
      labels = rows.map((r) => str(r[xKey]));
      series = yKeys.slice(0, 8).map((k) => ({ name: k === "value" || k === "y" ? str(raw.name ?? raw.title ?? "Value") : k.charAt(0).toUpperCase() + k.slice(1), values: rows.map((r) => num(r[k]) ?? 0) }));
    }
  }
  series = series.filter((s) => s.values.length);
  if (kind === "scatter" && !points.length && series.length) {
    series[0]!.values.forEach((y, i) => points.push({ x: num(labels[i]) ?? i + 1, y, ...(labels[i] ? { label: labels[i] } : {}) }));
  }
  if (kind !== "scatter" && !series.length) return null;
  if (kind === "scatter" && !points.length) return null;
  const n = Math.max(0, ...series.map((s) => s.values.length));
  if (labels.length < n) for (let i = labels.length; i < n; i++) labels.push(String(i + 1));
  labels = labels.slice(0, Math.max(n, kind === "scatter" ? 0 : 1));
  for (const s of series) while (s.values.length < labels.length) s.values.push(0);
  if ((kind === "pie" || kind === "donut") && series.length > 1) series = [series[0]!];
  const height = num(raw.height);
  return {
    kind, labels, series, ...(points.length ? { points } : {}),
    ...(raw.title ? { title: str(raw.title, 90) } : {}),
    // A currency symbol given as the unit ("$") reads before the number: $500, never 500 $.
    ...(raw.unit && !(CURRENCY_SIGN.test(str(raw.unit, 12).trim()) && !raw.prefix) ? { unit: str(raw.unit, 12) } : {}),
    ...(raw.prefix || (raw.unit && CURRENCY_SIGN.test(str(raw.unit, 12).trim())) ? { prefix: str(raw.prefix ?? str(raw.unit, 12).trim(), 4) } : {}),
    ...(raw.caption ? { caption: str(raw.caption, 240) } : {}),
    ...(raw.xLabel ?? raw.xTitle ?? raw.x_label ? { xLabel: str(raw.xLabel ?? raw.xTitle ?? raw.x_label, 40) } : {}),
    ...(raw.yLabel ?? raw.yTitle ?? raw.y_label ? { yLabel: str(raw.yLabel ?? raw.yTitle ?? raw.y_label, 40) } : {}),
    ...(height ? { height: Math.max(160, Math.min(520, height)) } : {}),
  };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const r1 = (n: number) => Math.round(n * 10) / 10;

function niceTicks(min: number, max: number, count = 5): number[] {
  if (min === max) { max = min + 1; }
  const span = max - min, step0 = span / count, mag = Math.pow(10, Math.floor(Math.log10(step0))), err = step0 / mag;
  const step = (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1) * mag;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, out: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v / step) * step);
  return out;
}

function fmt(n: number, spec: ChartSpec, compact = true): string {
  const abs = Math.abs(n);
  const body = compact && abs >= 10_000 ? n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 }) : n.toLocaleString("en-US", { maximumFractionDigits: abs < 10 ? 2 : abs < 100 ? 1 : 0 });
  const unit = spec.unit ? (spec.unit === "%" ? "%" : ` ${spec.unit}`) : "";
  return `${spec.prefix ?? ""}${body}${unit}`;
}

const color = (i: number) => `var(--nxk-c${(i % 8) + 1})`;

/** The chart as an SVG figure (HTML string). */
let gradSeq = 0, gradBase = "nxkg";

/** Render a chart spec to an SVG figure. Pass `idBase` for ids that match between server and client renders. */
export function renderChart(spec: ChartSpec, idBase?: string): string {
  gradBase = idBase ?? `nxkg${++gradSeq}`;
  const W = 640, H = spec.height ?? (spec.kind === "pie" || spec.kind === "donut" ? 260 : spec.kind === "hbar" ? Math.max(260, spec.labels.length * 40 + 24) : 280);
  const legend = spec.series.length > 1 && spec.kind !== "pie" && spec.kind !== "donut"
    ? `<div class="nxk-legend">${spec.series.map((s, i) => `<span><i style="background:${color(i)}"></i>${esc(s.name)}</span>`).join("")}</div>` : "";
  const head = spec.title ? `<figcaption class="nxk-chart-title">${esc(spec.title)}</figcaption>` : "";
  const cap = spec.caption ? `<p class="nxk-chart-cap">${esc(spec.caption)}</p>` : "";
  let body = "";
  if (spec.kind === "pie" || spec.kind === "donut") body = pie(spec, W, H);
  else if (spec.kind === "scatter") body = scatter(spec, W, H);
  else if (spec.kind === "hbar") body = hbar(spec, W, H);
  else body = cartesian(spec, W, H);
  return `<figure class="nxk-chart" data-kind="${spec.kind}">${head}${legend}${body}${cap}</figure>`;
}

function cartesian(spec: ChartSpec, W: number, H: number): string {
  const stacked = spec.kind === "stacked";
  const n = spec.labels.length;
  const totals = spec.labels.map((_, i) => spec.series.reduce((s, x) => s + Math.max(0, x.values[i] ?? 0), 0));
  const all = stacked ? totals : spec.series.flatMap((s) => s.values);
  const lo = Math.min(0, ...all), hi = Math.max(0, ...all);
  const ticks = niceTicks(lo, hi);
  const t0 = ticks[0]!, t1 = ticks[ticks.length - 1]!;
  const labelW = Math.max(...ticks.map((t) => fmt(t, spec).length)) * 6.6 + 10;
  // Axis titles take a strip below the x labels and left of the y ticks.
  const yT = spec.yLabel ? 18 : 0, xT = spec.xLabel ? 18 : 0;
  const L = Math.min(96, Math.max(34, labelW)) + yT, R = 12, T = 12, B = 30 + xT;
  const pw = W - L - R, ph = H - T - B;
  const y = (v: number) => T + ph - ((v - t0) / (t1 - t0 || 1)) * ph;
  const band = pw / Math.max(1, n);
  const cx = (i: number) => L + band * i + band / 2;
  const grid = ticks.map((t) => `<line class="nxk-gl${t === 0 ? " nxk-zero" : ""}" x1="${L}" x2="${W - R}" y1="${r1(y(t))}" y2="${r1(y(t))}"/><text class="nxk-tick" x="${L - 8}" y="${r1(y(t)) + 4}" text-anchor="end">${esc(fmt(t, spec))}</text>`).join("");
  const every = Math.max(1, Math.ceil(n / Math.floor(pw / 56)));
  const xl = spec.labels.map((l, i) => (i % every === 0 ? `<text class="nxk-tick" x="${r1(cx(i))}" y="${H - 10 - xT}" text-anchor="middle">${esc(l.length > 12 ? `${l.slice(0, 11)}…` : l)}</text>` : "")).join("")
    + (spec.xLabel ? `<text class="nxk-tick nxk-axis-title" x="${r1(L + pw / 2)}" y="${H - 6}" text-anchor="middle">${esc(spec.xLabel)}</text>` : "")
    + (spec.yLabel ? `<text class="nxk-tick nxk-axis-title" x="0" y="0" text-anchor="middle" transform="translate(12 ${r1(T + ph / 2)}) rotate(-90)">${esc(spec.yLabel)}</text>` : "");
  let marks = "";
  if (spec.kind === "bar" || stacked) {
    const k = stacked ? 1 : spec.series.length;
    const gw = Math.min(band * 0.72, 22 * k + 8 * (k - 1) + 24), bw = Math.max(3, (gw - (k - 1) * 3) / k);
    spec.labels.forEach((label, i) => {
      let base = 0;
      spec.series.forEach((s, j) => {
        const v = s.values[i] ?? 0;
        const x = stacked ? cx(i) - bw / 2 : cx(i) - gw / 2 + j * (bw + 3);
        const from = stacked ? base : 0, to = stacked ? base + Math.max(0, v) : v;
        if (stacked) base = to;
        const yTop = y(Math.max(from, to)), yBot = y(Math.min(from, to));
        const h = Math.max(1, yBot - yTop), rad = Math.min(5, bw / 2, h / 2);
        const tip = `${label} · ${spec.series.length > 1 ? `${s.name}: ` : ""}${fmt(v, spec, false)}`;
        marks += `<rect class="nxk-bar" data-tip="${esc(tip)}" style="--i:${i};fill:${color(j)}" x="${r1(x)}" y="${r1(yTop)}" width="${r1(bw)}" height="${r1(h)}" rx="${r1(rad)}"><title>${esc(tip)}</title></rect>`;
      });
    });
  } else {
    spec.series.forEach((s, j) => {
      const pts = s.values.map((v, i) => [cx(i), y(v)] as const);
      const d = smooth(pts);
      // Every line gets a soft fill from its own trace down to the bottom of the plot, fading to nothing exactly at the box edge
      // (userSpaceOnUse, so the fade ends at the plot floor whatever the series' shape). "area" is simply a stronger fill.
      if (pts.length > 1) {
        const gid = `${gradBase}-${j}`, top = Math.min(...pts.map((p) => p[1])), floor = T + ph;
        const a = (spec.kind === "area" ? 0.34 : 0.2) * (spec.series.length > 1 ? 0.6 : 1);
        marks += `<defs><linearGradient id="${gid}" gradientUnits="userSpaceOnUse" x1="0" y1="${r1(top)}" x2="0" y2="${r1(floor)}"><stop offset="0" style="stop-color:${color(j)};stop-opacity:${r2(a)}"/><stop offset=".55" style="stop-color:${color(j)};stop-opacity:${r2(a * 0.38)}"/><stop offset="1" style="stop-color:${color(j)};stop-opacity:0"/></linearGradient></defs><path class="nxk-area" fill="url(#${gid})" d="${d}L${r1(pts[pts.length - 1]![0])} ${r1(floor)}L${r1(pts[0]![0])} ${r1(floor)}Z"/>`;
      }
      marks += `<path class="nxk-line" pathLength="1" style="stroke:${color(j)};--j:${j}" d="${d}"/>`;
      if (n <= 40) marks += pts.map(([px, py], i) => `<circle class="nxk-dot" r="3.5" cx="${r1(px)}" cy="${r1(py)}" style="fill:${color(j)}"><title>${esc(`${spec.labels[i]} · ${spec.series.length > 1 ? `${s.name}: ` : ""}${fmt(s.values[i]!, spec, false)}`)}</title></circle>`).join("");
    });
    // One hover column per x: the runtime shows every series' value at that point.
    marks += spec.labels.map((label, i) => `<rect class="nxk-hit" x="${r1(L + band * i)}" y="${T}" width="${r1(band)}" height="${ph}" data-tip="${esc(`${label} · ${spec.series.map((s) => `${spec.series.length > 1 ? `${s.name}: ` : ""}${fmt(s.values[i] ?? 0, spec, false)}`).join(" · ")}`)}"/>`).join("");
  }
  return `<svg class="nxk-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.title ?? "Chart")}">${grid}${xl}${marks}</svg>`;
}

function r2(v: number): number { return Math.round(v * 100) / 100; }

function smooth(pts: readonly (readonly [number, number])[]): string {
  if (!pts.length) return "";
  let d = `M${r1(pts[0]![0])} ${r1(pts[0]![1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!, p1 = pts[i]!, p2 = pts[i + 1]!, p3 = pts[i + 2] ?? p2;
    const lo = Math.min(p1[1], p2[1]), hi = Math.max(p1[1], p2[1]);
    const c1y = Math.max(lo, Math.min(hi, p1[1] + (p2[1] - p0[1]) / 6)), c2y = Math.max(lo, Math.min(hi, p2[1] - (p3[1] - p1[1]) / 6));
    d += `C${r1(p1[0] + (p2[0] - p0[0]) / 6)} ${r1(c1y)} ${r1(p2[0] - (p3[0] - p1[0]) / 6)} ${r1(c2y)} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return d;
}

/** A label on at most two lines of about `max` characters, split at a space; longer text ends with an ellipsis. */
function wrap2(label: string, max: number): string[] {
  if (label.length <= max) return [label];
  let cut = label.lastIndexOf(" ", max);
  if (cut < max * 0.4) cut = label.indexOf(" ", max);
  if (cut < 0) return [`${label.slice(0, max - 1)}…`];
  const a = label.slice(0, cut), b = label.slice(cut + 1);
  return [a, b.length > max ? `${b.slice(0, max - 1)}…` : b];
}

function hbar(spec: ChartSpec, W: number, H: number): string {
  const s = spec.series[0]!, n = spec.labels.length;
  const hi = Math.max(0, ...s.values), lo = Math.min(0, ...s.values);
  // long labels wrap onto two lines instead of being cut: the label column fits the longest line
  const lines = spec.labels.map((l) => wrap2(l, 24));
  const L = Math.min(220, Math.max(60, Math.max(...lines.flat().map((l) => l.length)) * 6.6 + 18)), R = 70, T = 8, B = 8;
  const pw = W - L - R, row = (H - T - B) / Math.max(1, n), bh = Math.min(28, row * 0.6);
  const x = (v: number) => L + ((v - lo) / (hi - lo || 1)) * pw;
  let out = "";
  spec.labels.forEach((label, i) => {
    const v = s.values[i] ?? 0, cy = T + row * i + row / 2, x0 = x(Math.min(0, v)), w = Math.max(2, Math.abs(x(v) - x(0)));
    const tip = `${label} · ${fmt(v, spec, false)}`;
    const ls = lines[i]!;
    out += `<text class="nxk-tick nxk-cat" x="${L - 10}" y="${r1(cy + 4 - (ls.length - 1) * 6.5)}" text-anchor="end">${ls.map((t, k) => `<tspan x="${L - 10}"${k ? ' dy="13"' : ""}>${esc(t)}</tspan>`).join("")}</text>`;
    out += `<rect class="nxk-bar nxk-hb" data-tip="${esc(tip)}" style="--i:${i};fill:${color(0)}" x="${r1(x0)}" y="${r1(cy - bh / 2)}" width="${r1(w)}" height="${r1(bh)}" rx="${r1(Math.min(5, bh / 2))}"><title>${esc(tip)}</title></rect>`;
    out += `<text class="nxk-val" x="${r1(x0 + w + 8)}" y="${r1(cy + 4)}">${esc(fmt(v, spec))}</text>`;
  });
  return `<svg class="nxk-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.title ?? "Chart")}">${out}</svg>`;
}

function pie(spec: ChartSpec, W: number, H: number): string {
  const s = spec.series[0]!;
  const vals = s.values.map((v) => Math.max(0, v)), sum = vals.reduce((a, b) => a + b, 0) || 1;
  const r = Math.min(H / 2 - 12, 118), cx = r + 16, cy = H / 2, inner = spec.kind === "donut" ? r * 0.62 : 0;
  let a = -90, arcs = "";
  const P = (deg: number, rad: number) => [cx + rad * Math.cos((deg * Math.PI) / 180), cy + rad * Math.sin((deg * Math.PI) / 180)] as const;
  vals.forEach((v, i) => {
    const sweep = (v / sum) * 360;
    if (sweep <= 0) return;
    const a0 = a, a1 = a + Math.min(sweep, 359.99); a += sweep;
    const [x0, y0] = P(a0, r), [x1, y1] = P(a1, r), large = a1 - a0 > 180 ? 1 : 0;
    const tip = `${spec.labels[i]} · ${fmt(v, spec, false)} (${Math.round((v / sum) * 100)}%)`;
    const d = inner
      ? (() => { const [x2, y2] = P(a1, inner), [x3, y3] = P(a0, inner); return `M${r1(x0)} ${r1(y0)}A${r} ${r} 0 ${large} 1 ${r1(x1)} ${r1(y1)}L${r1(x2)} ${r1(y2)}A${r1(inner)} ${r1(inner)} 0 ${large} 0 ${r1(x3)} ${r1(y3)}Z`; })()
      : `M${cx} ${cy}L${r1(x0)} ${r1(y0)}A${r} ${r} 0 ${large} 1 ${r1(x1)} ${r1(y1)}Z`;
    arcs += `<path class="nxk-slice" data-tip="${esc(tip)}" style="--i:${i};fill:${color(i)}" d="${d}"><title>${esc(tip)}</title></path>`;
  });
  // values that are already shares (they add up to 100%) have no meaningful "total": the centre names the biggest slice instead
  const pct = (v: number) => `${Math.round((v / sum) * 100)}%`;
  const shares = vals.every((v, i) => fmt(v, spec) === pct(v) || Math.abs(v - (v / sum) * 100) < 0.6 && i >= 0) && Math.abs(sum - 100) < 1.5;
  const top = vals.indexOf(Math.max(...vals));
  const center = !inner ? "" : shares
    ? `<text class="nxk-total" x="${cx}" y="${cy - 2}" text-anchor="middle">${esc(pct(vals[top]!))}</text><text class="nxk-tick" x="${cx}" y="${cy + 16}" text-anchor="middle">${esc((spec.labels[top] ?? "").slice(0, 16))}</text>`
    : `<text class="nxk-total" x="${cx}" y="${cy - 2}" text-anchor="middle">${esc(fmt(sum, spec))}</text><text class="nxk-tick" x="${cx}" y="${cy + 16}" text-anchor="middle">Total</text>`;
  const lx = cx + r + 32, rowH = Math.min(26, (H - 24) / Math.max(1, vals.length));
  const top0 = cy - (rowH * vals.length) / 2 + rowH / 2, vx = Math.min(W - lx - 8, 250);
  const legend = vals.map((v, i) => `<g transform="translate(${r1(lx)} ${r1(top0 + i * rowH)})"><rect x="0" y="-6" width="10" height="10" rx="3" style="fill:${color(i)}"/><text class="nxk-leg" x="18" y="3">${esc((spec.labels[i] ?? "").slice(0, 26))}</text><text class="nxk-leg nxk-legv" x="${vx}" y="3" text-anchor="end">${esc(shares || fmt(v, spec) === pct(v) ? pct(v) : `${fmt(v, spec)} · ${pct(v)}`)}</text></g>`).join("");
  return `<svg class="nxk-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.title ?? "Chart")}">${arcs}${center}${legend}</svg>`;
}

function scatter(spec: ChartSpec, W: number, H: number): string {
  const pts = spec.points ?? [];
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const xt = niceTicks(Math.min(...xs), Math.max(...xs)), yt = niceTicks(Math.min(0, ...ys), Math.max(...ys));
  const L = 52, R = 14, T = 12, B = 30, pw = W - L - R, ph = H - T - B;
  const X = (v: number) => L + ((v - xt[0]!) / (xt[xt.length - 1]! - xt[0]! || 1)) * pw;
  const Y = (v: number) => T + ph - ((v - yt[0]!) / (yt[yt.length - 1]! - yt[0]! || 1)) * ph;
  const grid = yt.map((t) => `<line class="nxk-gl" x1="${L}" x2="${W - R}" y1="${r1(Y(t))}" y2="${r1(Y(t))}"/><text class="nxk-tick" x="${L - 8}" y="${r1(Y(t)) + 4}" text-anchor="end">${esc(fmt(t, spec))}</text>`).join("")
    + xt.map((t) => `<text class="nxk-tick" x="${r1(X(t))}" y="${H - 10}" text-anchor="middle">${esc(t.toLocaleString("en-US"))}</text>`).join("");
  const dots = pts.map((p, i) => { const tip = `${p.label ? `${p.label} · ` : ""}${p.x}, ${fmt(p.y, spec, false)}`; return `<circle class="nxk-dot nxk-sc" data-tip="${esc(tip)}" style="--i:${i};fill:${color(0)}" r="5" cx="${r1(X(p.x))}" cy="${r1(Y(p.y))}"><title>${esc(tip)}</title></circle>`; }).join("");
  return `<svg class="nxk-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.title ?? "Chart")}">${grid}${dots}</svg>`;
}
