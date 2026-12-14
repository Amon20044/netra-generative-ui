// Netra PartStream, gallery step. One HTML page with every picture of one or more rendered runs, a row per prompt and a column
// per run, so the same prompt can be compared across formats, models or engine versions. When the review changed a Netra scene,
// the first scene the model wrote is shown under the final one. Each picture carries its timing and what the engine measured.
// No dependencies: the page links the PNGs in the run folders.
//
// Usage: node gallery.mjs --dir runs/<run A> [--dir runs/<run B> ...] [--out gallery.html]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve, relative, dirname, basename } from "node:path";
import { SETS } from "./prompts.mjs";
import { HERE, arg } from "./lib.mjs";

const dirs = process.argv.flatMap((a, i) => (a === "--dir" ? [process.argv[i + 1]] : a.startsWith("--dir=") ? [a.slice(6)] : [])).filter(Boolean).map((d) => resolve(d));
if (!dirs.length) { console.error("--dir <run folder> is required (repeat it for more columns)"); process.exit(1); }
const OUT = resolve(String(arg("out", join(HERE, "gallery.html"))));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const sec = (ms) => (typeof ms === "number" ? `${(ms / 1000).toFixed(1)} s` : "-");

const runs = dirs.map((d) => {
  const rj = join(d, "render.json");
  if (!existsSync(rj)) { console.error(`${d} has no render.json (run render.mjs first)`); process.exit(1); }
  const rec = (id) => (existsSync(join(d, `${id}.json`)) ? JSON.parse(readFileSync(join(d, `${id}.json`), "utf8")) : null);
  return { dir: d, name: basename(d), rows: JSON.parse(readFileSync(rj, "utf8")).rows, rec };
});
const ids = [...new Set(runs.flatMap((r) => r.rows.map((x) => x.id)))];
const prompts = Object.values(SETS).flat();

const tile = (run, id) => {
  const fin = run.rows.find((x) => x.id === id && x.stage === "final"), first = run.rows.find((x) => x.id === id && x.stage === "first"), r = run.rec(id);
  if (!fin) return "<td class=none>not run</td>";
  const img = (row, label) => `<figure><img loading=lazy src="${esc(relative(dirname(OUT), join(run.dir, row.shot)))}" alt="${esc(`${id} ${label}`)}"><figcaption>${esc(label)}${row.drawn ? "" : " · not drawn"}${row.measured?.problems != null ? ` · ${row.measured.problems} problem${row.measured.problems === 1 ? "" : "s"} measured` : ""}${row.moves ? " · moves" : ""}</figcaption></figure>`;
  const timing = r ? (r.format === "threejs" ? `first pixel ${sec(r.firstPartMs)}` : `first part ${sec(r.firstPartMs)} · whole scene ${sec(r.firstSceneMs)} · done ${sec(r.totalMs)}`) : "";
  return `<td>${img(fin, first ? "after review" : "final")}${first ? img(first, "as first written") : ""}<p class=t>${esc(timing)}</p></td>`;
};

const html = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Netra PartStream gallery</title>
<style>
body{font:14px/1.45 system-ui,sans-serif;margin:24px;color:#1d1d1f;background:#fafafa}
h1{font-size:20px;margin:0 0 4px}p.s{color:#555;margin:0 0 16px}
table{border-collapse:collapse}th,td{vertical-align:top;padding:8px;border-bottom:1px solid #e4e4e4;text-align:left}
th{position:sticky;top:0;background:#fafafa;font-weight:600}td.p{max-width:260px}td.p b{display:block}td.none{color:#888}
figure{margin:0 0 6px}img{width:360px;height:240px;object-fit:contain;background:#fff;border:1px solid #e4e4e4;display:block}
figcaption,p.t{font-size:12px;color:#555;margin:2px 0 0}ul{margin:4px 0 0;padding-left:18px;color:#555;font-size:12px}
</style>
<h1>Netra PartStream gallery</h1><p class=s>${runs.length} run${runs.length === 1 ? "" : "s"}, ${ids.length} prompts. Pictures are 960×640 stills taken 2.5 s after the scene was ready.</p>
<table><tr><th>Prompt</th>${runs.map((r) => `<th>${esc(r.name)}</th>`).join("")}</tr>
${ids.map((id) => { const p = prompts.find((x) => x.id === id); return `<tr><td class=p><b>${esc(id)}</b>${esc(p?.prompt ?? "")}<ul>${(p?.items ?? []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></td>${runs.map((r) => tile(r, id)).join("")}</tr>`; }).join("\n")}
</table>`;
writeFileSync(OUT, html);
console.log(`wrote ${OUT}`);
