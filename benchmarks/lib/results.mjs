// Writes one timestamped JSON per run and one results/latest.md table. Results never contain the key or the request headers.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fmt } from "./figure.mjs";

export const RESULTS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../results");

export function stamp(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

/** rows: [{suite, metric, figure?, text?, note}] ; figure is a figure.mjs object. */
export function renderTable(rows, generatedAt) {
  const lines = [
    "# Netra benchmark results (latest)",
    "",
    `Generated ${generatedAt}. Source column: provider = reported by the model provider; estimate = computed from text length; measured = timed or sized on this machine; n/a = not available (reason given).`,
    "",
    "| Suite | Metric | Value | Source | Note |",
    "|---|---|---|---|---|",
  ];
  for (const r of rows) {
    const value = r.figure ? fmt(r.figure, r.unit ?? "") : (r.text ?? "");
    const source = r.figure ? (r.figure.source ?? "n/a") : "";
    const extra = r.figure?.reason ? r.figure.reason : "";
    const note = [r.note ?? "", extra].filter(Boolean).join("; ").replace(/\|/g, "/").replace(/\n/g, " ");
    lines.push(`| ${r.suite} | ${r.metric} | ${value} | ${source} | ${note} |`);
  }
  return lines.join("\n") + "\n";
}

export function writeRun(run, dir = RESULTS_DIR) {
  mkdirSync(dir, { recursive: true });
  const name = `${stamp(new Date(run.generatedAt))}.json`;
  const path = join(dir, name);
  writeFileSync(path, JSON.stringify(run, null, 2) + "\n");
  writeFileSync(join(dir, "latest.md"), renderTable(run.rows, run.generatedAt));
  return path;
}
