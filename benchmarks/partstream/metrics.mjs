// Netra PartStream, metrics step. Reads the records of one or more runs and prints one table: median and 90th percentile of every
// timing, tokens and model calls, plus how many problems the engine measures in the scenes before and after its review.
// When a run has been rendered (render.mjs), how many answers drew and moved is added, and when it has been graded
// (grade.mjs --score), the checklist score. The --json file is what the leaderboard reads (benchmarks/leaderboard).
//
// Usage: node metrics.mjs --dir runs/<run folder> [--dir runs/<another>] [--pkg path/to/netra-engine] [--json out.json]
// The problem count uses the engine given with --pkg for every run, so runs made with older engines are measured the same way.
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve, basename } from "node:path";
import { loadEngine, quantiles, measure } from "./lib.mjs";
import { SETS } from "./prompts.mjs";

const dirs = process.argv.flatMap((a, i) => (a === "--dir" ? [process.argv[i + 1]] : a.startsWith("--dir=") ? [a.slice(6)] : [])).filter(Boolean).map((d) => resolve(d));
if (!dirs.length) { console.error("--dir <run folder> is required (repeat it to compare runs)"); process.exit(1); }
const jsonOut = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;
const engine = await loadEngine();
const promptOf = (id) => Object.values(SETS).flat().find((p) => p.id === id);

const TIMES = [
  ["firstTextMs", "first words"], ["sceneStartMs", "scene placeholder"], ["firstPartMs", "first part on screen"], ["firstSceneMs", "whole scene"], ["totalMs", "answer done"],
];
const COUNTS = [["modelCalls", "model calls"], ["promptTokens", "prompt tokens"], ["completionTokens", "completion tokens"], ["livePartCount", "parts streamed"]];

const summary = {};
for (const dir of dirs) {
  const recs = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8"))).filter((r) => r.promptId && !r.failed);
  const col = (k) => quantiles(recs.map((r) => r[k]));
  const first = recs[0] ?? {};
  const s = { records: recs.length, format: first.format ?? "netra", model: first.model ?? null, set: first.set ?? null, temperature: first.temperature ?? null, reasoning: first.reasoning ?? first.reasoningEffort ?? null, dates: (() => { const d = recs.map((r) => r.at?.slice(0, 10)).filter(Boolean).sort(); return d.length ? [d[0], d.at(-1)] : null; })(), engineThatRan: first.engine ?? first.engineRev ?? null, times: {}, counts: {} };
  for (const [k] of TIMES) s.times[k] = col(k);
  for (const [k] of COUNTS) s.counts[k] = col(k);
  if (s.format !== "threejs") {
    const before = recs.map((r) => measure(engine.root, r.firstScene?.spec)?.problems), after = recs.map((r) => measure(engine.root, r.finalScene?.spec)?.problems);
    const sum = (xs) => xs.reduce((a, x) => a + (x ?? 0), 0);
    s.problems = { beforeReview: sum(before), afterReview: sum(after), scenesWithNone: after.filter((x) => x === 0).length, scenesChangedByReview: recs.filter((r) => JSON.stringify(r.firstScene?.spec) !== JSON.stringify(r.finalScene?.spec)).length, unreadable: after.filter((x) => x == null).length };
    s.errors = recs.reduce((a, r) => a + (r.errors?.length ?? 0), 0);
    // motion the scene declares: any "anim" in the final spec. Pixels miss a round part spinning in place, the spec does not.
    const animated = (spec) => { let hit = false; const v = (x) => { if (hit || !x || typeof x !== "object") return; if (!Array.isArray(x) && x.anim) { hit = true; return; } Object.values(x).forEach(v); }; v(spec); return hit; };
    const asked = recs.filter((r) => promptOf(r.promptId)?.moves), still = recs.filter((r) => !promptOf(r.promptId)?.moves);
    s.declaresMotion = { whenAsked: [asked.filter((r) => animated(r.finalScene?.spec)).length, asked.length], unasked: [still.filter((r) => animated(r.finalScene?.spec)).length, still.length] };
  }
  const rj = join(dir, "render.json");
  if (existsSync(rj)) {
    const rows = JSON.parse(readFileSync(rj, "utf8")).rows.filter((r) => r.stage === "final");
    const asks = (id) => !!promptOf(id)?.moves;
    const askedRows = rows.filter((r) => asks(r.id)), stillRows = rows.filter((r) => !asks(r.id));
    s.render = { drawn: rows.filter((r) => r.drawn).length, of: rows.length, movesWhenAsked: [askedRows.filter((r) => r.moves).length, askedRows.length], movesUnasked: [stillRows.filter((r) => r.moves).length, stillRows.length], coverage: quantiles(rows.map((r) => r.coverage)) };
  }
  // checklist grades, when grade.mjs --score has written them for this run
  const gj = join(dir, "grades.json");
  if (existsSync(gj)) {
    const g = JSON.parse(readFileSync(gj, "utf8"));
    s.grades = { ...g.summary, rows: g.rows.map((r) => ({ id: r.id, items: r.items, drawn: r.drawn })) };
  }
  summary[basename(dir)] = s;
}

const ms = (q) => (q.median == null ? "-" : `${(q.median / 1000).toFixed(1)} s / ${(q.p90 / 1000).toFixed(1)} s`);
const num = (q) => (q.median == null ? "-" : `${Math.round(q.median).toLocaleString("en-US")} / ${Math.round(q.p90).toLocaleString("en-US")}`);
const names = Object.keys(summary);
const lines = [`| median / p90 | ${names.join(" | ")} |`, `| --- | ${names.map(() => "---").join(" | ")} |`];
lines.push(`| records | ${names.map((n) => summary[n].records).join(" | ")} |`);
for (const [k, label] of TIMES) lines.push(`| ${label} | ${names.map((n) => ms(summary[n].times[k])).join(" | ")} |`);
for (const [k, label] of COUNTS) lines.push(`| ${label} | ${names.map((n) => num(summary[n].counts[k])).join(" | ")} |`);
lines.push(`| problems measured, before → after review | ${names.map((n) => (summary[n].problems ? `${summary[n].problems.beforeReview} → ${summary[n].problems.afterReview}` : "not measured")).join(" | ")} |`);
lines.push(`| scenes the review changed | ${names.map((n) => summary[n].problems?.scenesChangedByReview ?? "-").join(" | ")} |`);
lines.push(`| drawn | ${names.map((n) => (summary[n].render ? `${summary[n].render.drawn} of ${summary[n].render.of}` : "not rendered")).join(" | ")} |`);
lines.push(`| moving, where the prompt asks for motion | ${names.map((n) => (summary[n].render ? summary[n].render.movesWhenAsked.join(" of ") : "-")).join(" | ")} |`);
lines.push(`| scene declares motion, where the prompt asks for it | ${names.map((n) => summary[n].declaresMotion?.whenAsked.join(" of ") ?? "can't tell").join(" | ")} |`);
lines.push(`| moving, where it does not (camera spin counts) | ${names.map((n) => (summary[n].render ? summary[n].render.movesUnasked.join(" of ") : "-")).join(" | ")} |`);
lines.push(`| checklist score | ${names.map((n) => (summary[n].grades ? `${(summary[n].grades.items * 100).toFixed(1)}%` : "not graded")).join(" | ")} |`);
console.log(`engine used to measure: ${engine.rev.version} ${engine.rev.commit ?? ""} ${engine.rev.build}\n`);
console.log(lines.join("\n"));
if (jsonOut) { writeFileSync(jsonOut, JSON.stringify({ measuredWith: engine.rev, runs: summary }, null, 1)); console.log(`\nwrote ${jsonOut}`); }
