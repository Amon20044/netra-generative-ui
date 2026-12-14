// Netra leaderboard, sources. Each reader turns one benchmark's committed results into measurements for score.mjs.
// Readers only read numbers the benchmark already wrote. They never call a model and never read raw model output.
// `read(path)` returns parsed JSON, and `read(path, "text")` the file as text. It is passed in so the readers can be
// tested without files.
import { join } from "node:path";
import { median } from "./score.mjs";

const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
const count = (n) => Math.round(n).toLocaleString("en-US");
const kb = (b) => `${Math.round(b / 1024)} KB`;
const share = (hits, of) => `${hits}/${of}`;

/** Parsed JSON, or null when the file is not there. Any other read error is thrown. */
function readIfThere(read, path) {
  try { return read(path); } catch (e) { if (e?.code === "ENOENT") return null; throw e; }
}

/** A small builder so every reader writes measurements the same way. */
function collector(board, track, trackLabel) {
  const out = [];
  const add = (kind) => (entry, area, metric, value, shown, n = null) => {
    if (value == null || Number.isNaN(value)) return;
    out.push({ board, area, track, trackLabel, metric, entry, kind, value, shown, n });
  };
  // An area this source could not measure for an entry, and why. Shown beside the board, never scored.
  const gap = (entry, area, metric, reason) => out.push({ board, area, track, trackLabel, metric, entry, kind: "gap", reason });
  return { out, rate: add("rate"), lower: add("lower"), gap };
}

/** A share over the records a check applied to (null = not checked), with the unchecked ones named. */
function checkedShare(recs, get) {
  const checked = recs.filter((r) => get(r) != null);
  const hits = checked.filter((r) => get(r) === true).length;
  const note = checked.length < recs.length ? ` (${recs.length - checked.length} of ${recs.length} not checked)` : "";
  return { n: checked.length, value: checked.length ? hits / checked.length : null, shown: `${share(hits, checked.length)}${note}` };
}

/** Entries a source format maps to. A mapping may name one entry or several (one renderer used by two entries). */
const entriesOf = (map, key) => [map?.[key]].flat().filter(Boolean);

/**
 * benchmarks/headtohead: one run folder. Validity by each format's own validator, Chrome renders, timings and tokens
 * per record, and the gzipped renderer bundles from offline-packages.json.
 */
export function headtohead(src, read) {
  const latest = read(join(src.dir, "results/latest.json"));
  const { out, rate, lower, gap } = collector("2d", src.track ?? "headtohead", src.label ?? "head-to-head");
  for (const format of Object.keys(src.formats)) {
    const recs = latest.records.filter((r) => r.format === format);
    if (!recs.length) continue;
    const ok = recs.filter((r) => r.status === "ok");
    for (const entry of entriesOf(src.formats, format)) {
      const v = checkedShare(recs, (r) => r.validity?.valid);
      if (v.n) rate(entry, "valid", "valid by its own validator", v.value, v.shown, v.n);
      else gap(entry, "valid", "valid by its own validator", recs.find((r) => r.validity?.reason)?.validity.reason ?? "no validator");
      const drawn = recs.filter((r) => r.render?.rendered === true).length;
      rate(entry, "draws", "rendered in Chrome, no page error stopped it", drawn / recs.length, share(drawn, recs.length), recs.length);
      const t = (k) => median(ok.map((r) => r[k]));
      lower(entry, "speed", "first drawable UI, median", t("firstRenderableMs"), seconds(t("firstRenderableMs")), ok.length);
      lower(entry, "speed", "answer done, median", t("totalMs"), seconds(t("totalMs")), ok.length);
      lower(entry, "tokens", "tokens written, median", t("outputTokens"), count(t("outputTokens")), ok.length);
      lower(entry, "tokens", "tokens read, median", t("inputTokens"), count(t("inputTokens")), ok.length);
    }
  }
  // checklist grades for this run (grades.json, written by a grader against ../checklists.json), when present
  const gradesFile = join(src.dir, "results/grades.json");
  const grades = src.grades === false ? null : readIfThere(read, gradesFile);
  if (grades) {
    for (const format of Object.keys(src.formats)) {
      const g = grades.summary?.[format];
      if (!g) continue;
      for (const entry of entriesOf(src.formats, format)) {
        out.push({ board: "2d", area: "complete", track: src.track ?? "headtohead", trackLabel: src.label ?? "head-to-head", metric: "asked-for items seen", entry, kind: "rate", value: g.meanShare, shown: `${g.points}/${g.of} (${grades.grader ?? "grader not recorded"}${grades.blind === false ? ", not blind" : ""})`, n: g.prompts });
      }
    }
  }
  if (src.packages) {
    const pk = read(join(src.dir, "results/offline-packages.json"));
    for (const row of pk.rows) {
      for (const entry of entriesOf(src.packages, row.name)) {
        out.push({ board: "2d", area: "size", track: "packages", trackLabel: "renderer bundles", metric: "renderer bundle, gzip", entry, kind: "lower", value: row.gzipBytes, shown: `${kb(row.gzipBytes)} (${row.name} ${row.version})`, n: null });
      }
    }
  }
  // Formats that ship no renderer (the page is the model's own code) are named in the config. Zero bytes cannot be scored
  // as a ratio to the best (every renderer would score 0), so the area is left out for them, with the reason.
  for (const [format, why] of Object.entries(src.noRenderer ?? {})) {
    for (const entry of entriesOf(src.formats, format)) out.push({ board: "2d", area: "size", track: "packages", trackLabel: "renderer bundles", metric: "renderer bundle, gzip", entry, kind: "gap", reason: why });
  }
  return out;
}

/** benchmarks/openui-official, live track: OpenUI's seven prompts, each answer read by its own parser. */
export function openuiLive(src, read) {
  const live = read(src.file);
  const { out, rate, lower, gap } = collector("2d", src.track ?? "openui-live", src.label ?? "OpenUI prompts, live");
  for (const format of Object.keys(src.formats)) {
    const rows = live.rows.filter((r) => r.format === format);
    if (!rows.length) continue;
    const ok = rows.filter((r) => r.status === "ok");
    for (const entry of entriesOf(src.formats, format)) {
      const v = checkedShare(rows, (r) => r.valid);
      if (v.n) rate(entry, "valid", "valid by its own parser", v.value, v.shown, v.n);
      else gap(entry, "valid", "valid by its own parser", rows.find((r) => r.note)?.note ?? "no validator for these answers");
      const d = checkedShare(rows, (r) => r.rendered);
      if (d.n) rate(entry, "draws", "rendered by its renderer", d.value, d.shown, d.n);
      const asked = rows.reduce((a, r) => a + (r.asked ?? 0), 0), met = rows.reduce((a, r) => a + (r.met ?? 0), 0);
      if (asked) rate(entry, "complete", "asked-for items present", met / asked, share(met, asked), rows.length);
      const t = (k) => median(ok.map((r) => r[k]));
      lower(entry, "speed", "answer done, median", t("totalMs"), seconds(t("totalMs")), ok.length);
      lower(entry, "tokens", "tokens written, median", t("tokens"), count(t("tokens")), ok.length);
    }
  }
  return out;
}

/** benchmarks/openui-official, offline track: the same seven UIs written in each format, counted with one tokenizer. */
export function openuiOffline(src, read) {
  const res = read(src.file);
  const { out, lower } = collector("2d", src.track ?? "openui-offline", src.label ?? "OpenUI samples, offline");
  for (const format of Object.keys(src.formats)) {
    const total = res.total?.[format];
    for (const entry of entriesOf(src.formats, format)) lower(entry, "tokens", "same seven UIs, total tokens", total, count(total ?? 0), res.rows?.length ?? null);
  }
  return out;
}

/**
 * benchmarks/partstream: a results file written by `metrics.mjs --json`. One run per format. Motion is scored as
 * balanced accuracy: the share of motion prompts that move, averaged with the share of still prompts that stay still,
 * so a page that always spins its camera does not get full marks for motion it never built.
 */
export function partstream(src, read) {
  const res = read(src.file);
  const { out, rate, lower } = collector("3d", src.track ?? "partstream", src.label ?? "PartStream");
  for (const run of Object.values(res.runs)) {
    for (const entry of entriesOf(src.formats, run.format)) {
      const n = run.records;
      if (run.render) {
        rate(entry, "draws", "final picture drawn, not blank", run.render.drawn / run.render.of, share(run.render.drawn, run.render.of), run.render.of);
        const [mv, asked] = run.render.movesWhenAsked, [mu, still] = run.render.movesUnasked;
        if (asked && still) {
          const value = (mv / asked + (still - mu) / still) / 2;
          rate(entry, "motion", "moves when asked and stays still when not", value, `moves ${mv}/${asked} asked, still ${still - mu}/${still} not asked`, asked + still);
        }
      }
      if (run.grades && typeof run.grades.items === "number") {
        rate(entry, "complete", "checklist items seen", run.grades.items, `${(run.grades.items * 100).toFixed(1)}% (${run.grades.grader ?? "grader not recorded"})`, run.grades.n);
      }
      const q = (group, k) => run[group]?.[k]?.median ?? null;
      lower(entry, "speed", "first part on screen, median", q("times", "firstPartMs"), seconds(q("times", "firstPartMs") ?? 0), n);
      lower(entry, "speed", "whole scene, median", q("times", "firstSceneMs"), seconds(q("times", "firstSceneMs") ?? 0), n);
      lower(entry, "speed", "answer done, median", q("times", "totalMs"), seconds(q("times", "totalMs") ?? 0), n);
      lower(entry, "tokens", "tokens read, median", q("counts", "promptTokens"), count(q("counts", "promptTokens") ?? 0), n);
      lower(entry, "tokens", "tokens written, median", q("counts", "completionTokens"), count(q("counts", "completionTokens") ?? 0), n);
    }
  }
  return out;
}

export const READERS = { headtohead, "openui-live": openuiLive, "openui-offline": openuiOffline, partstream };

/** What each source ran: model, prompt count, date. Shown above the boards so every score can be traced to its run. */
export const ABOUT = {
  headtohead: (src, read) => {
    const j = read(join(src.dir, "results/latest.json"));
    // the run date comes from the call ledger (each call is logged before it is sent), not from when results were aggregated
    const ledger = readIfThere((p) => read(p, "text"), join(src.dir, "results/ledger.jsonl"));
    const days = typeof ledger === "string" ? [...new Set(ledger.split("\n").filter(Boolean).map((l) => JSON.parse(l).at?.slice(0, 10)).filter(Boolean))].sort() : [];
    return { model: [...new Set(j.records.map((r) => r.model))].join(", "), prompts: new Set(j.records.map((r) => r.promptId)).size, date: days.length ? (days.length > 1 ? `${days[0]} to ${days.at(-1)}` : days[0]) : null };
  },
  "openui-live": (src, read) => {
    const j = read(src.file);
    return { model: j.model, prompts: new Set(j.rows.map((r) => r.id)).size, date: j.generatedAt?.slice(0, 10) ?? null };
  },
  "openui-offline": (src, read) => {
    const j = read(src.file);
    return { model: "none: OpenUI's committed samples", prompts: j.rows.length, date: j.generatedAt?.slice(0, 10) ?? null };
  },
  partstream: (src, read) => {
    const runs = Object.values(read(src.file).runs);
    const r = runs[0] ?? {};
    const dates = runs.flatMap((x) => x.dates ?? []).sort();
    return { model: [...new Set(runs.map((x) => x.model))].join(", "), prompts: r.records ?? null, date: dates.length ? (dates[0] === dates.at(-1) ? dates[0] : `${dates[0]} to ${dates.at(-1)}`) : null, settings: `temperature ${r.temperature ?? "not recorded"}, reasoning ${r.reasoning ?? "not recorded"}` };
  },
};
