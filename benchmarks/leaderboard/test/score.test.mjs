// Leaderboard scoring and build. Run: node --test benchmarks/leaderboard/test/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { scoreMeasurements, scoreBoard, combineBoards, median } from "../score.mjs";
import { build, toJson, toMarkdown } from "../build.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const m = (entry, area, kind, value, extra = {}) => ({ board: "2d", area, track: "t", trackLabel: "t", metric: `${area}-m`, entry, kind, value, shown: String(value), ...extra });

test("a rate scores its share and an amount scores against the best in the same run", () => {
  const s = scoreMeasurements([m("a", "valid", "rate", 0.75), m("a", "speed", "lower", 2000), m("b", "speed", "lower", 4000), m("c", "speed", "lower", 0)]);
  assert.equal(s[0].score, 75);
  // c reached 0, so it is the best; a zero always scores 100
  assert.equal(s[3].score, 100);
  const t = scoreMeasurements([m("a", "speed", "lower", 2000), m("b", "speed", "lower", 4000)]);
  assert.equal(t[0].score, 100);
  assert.equal(t[1].score, 50);
});

test("a rate outside 0 to 1, a negative amount or an unknown kind is an error, never a silent score", () => {
  assert.throws(() => scoreMeasurements([m("a", "valid", "rate", 1.2)]), RangeError);
  assert.throws(() => scoreMeasurements([m("a", "speed", "lower", -1)]), RangeError);
  assert.throws(() => scoreMeasurements([m("a", "speed", "guess", 1)]), TypeError);
});

test("a board is the mean of the areas measured; missing areas are listed with the reason a source gave", () => {
  const b = scoreBoard("2d", [
    m("a", "valid", "rate", 1), m("a", "draws", "rate", 0.5),
    m("b", "draws", "rate", 1), m("b", "valid", "gap", null, { reason: "no schema" }),
  ]);
  const a = b.rows.find((r) => r.entry === "a"), bb = b.rows.find((r) => r.entry === "b");
  assert.equal(a.score, 75);
  assert.equal(a.measured, 2);
  assert.equal(bb.score, 100);
  assert.ok(bb.missing.includes("valid"));
  assert.deepEqual(bb.why.valid, ["no schema"]);
  // a gap is never scored
  assert.equal(b.metrics.some((x) => x.kind === "gap"), false);
  assert.throws(() => scoreBoard("2d", [m("a", "motion", "rate", 1)]), /not on the 2d board/);
});

test("equal scores share a rank", () => {
  const b = scoreBoard("2d", [m("a", "draws", "rate", 1), m("b", "draws", "rate", 1), m("c", "draws", "rate", 0.5)]);
  assert.deepEqual(b.rows.map((r) => r.rank), [1, 1, 3]);
});

test("the combined board follows the configured pairs, lists unpaired entries, and never ranks a missing board", () => {
  const two = scoreBoard("2d", [m("ui", "draws", "rate", 0.8), m("chat", "draws", "rate", 0.6), m("raw", "draws", "rate", 1), m("other", "draws", "rate", 0.9)]);
  const three = scoreBoard("3d", [{ ...m("parts", "draws", "rate", 0.6), board: "3d" }, { ...m("raw", "draws", "rate", 0.8), board: "3d" }]);
  const c = combineBoards([two, three], [
    { id: "engine", label: "Engine", from: { "2d": "ui", "3d": "parts" } },
    { id: "engine-chat", from: { "2d": "chat", "3d": "parts" } },
    { id: "raw", from: { "2d": "raw", "3d": "raw" } },
  ]);
  const row = (id) => c.rows.find((r) => r.entry === id);
  assert.equal(row("raw").score, 90);
  assert.equal(row("engine").score, 70);
  assert.equal(row("engine").label, "Engine");
  assert.equal(row("engine-chat").score, 60);
  assert.deepEqual(c.rows.filter((r) => r.rank).map((r) => r.entry), ["raw", "engine", "engine-chat"]);
  // "other" has no 3D result: listed, not ranked
  assert.equal(row("other").score, null);
  assert.deepEqual(row("other").lacks, ["3d"]);
  // without pairs, the same id on both boards is one engine
  assert.equal(combineBoards([two, three]).rows.find((r) => r.entry === "raw").score, 90);
  assert.throws(() => combineBoards([two, three], [{ label: "no id" }]), /needs an id/);
});

test("median ignores missing values", () => {
  assert.equal(median([3, null, 1, 2, NaN]), 2);
  assert.equal(median([]), null);
});

// A small head-to-head run in memory: validity counts only the records a validator checked.
const files = {
  "run/results/latest.json": {
    records: [
      { format: "x", model: "m", promptId: "p1", status: "ok", validity: { valid: true }, render: { rendered: true }, firstRenderableMs: 1000, totalMs: 2000, outputTokens: 100, inputTokens: 50 },
      { format: "x", model: "m", promptId: "p2", status: "ok", validity: { valid: null, reason: "not checkable" }, render: { rendered: true }, firstRenderableMs: 1000, totalMs: 2000, outputTokens: 100, inputTokens: 50 },
      { format: "y", model: "m", promptId: "p1", status: "ok", validity: { valid: null, reason: "no parser" }, render: { rendered: false }, firstRenderableMs: 2000, totalMs: 4000, outputTokens: 200, inputTokens: 50 },
    ],
  },
  "run/results/ledger.jsonl": '{"at":"2026-12-13T10:00:00Z"}\n',
  "run/results/offline-packages.json": { rows: [{ name: "pkg-x", version: "1.0.0", gzipBytes: 10240 }] },
};
const read = (p, as = "json") => {
  if (!(p in files)) { const e = new Error(`ENOENT ${p}`); e.code = "ENOENT"; throw e; }
  return as === "text" || typeof files[p] === "string" ? files[p] : files[p];
};
const config = {
  entries: { ex: { "2d": "Entry X" }, ey: { "2d": "Entry Y" } },
  sources: [{ reader: "headtohead", dir: "run", formats: { x: "ex", y: "ey" }, packages: { "pkg-x": "ex" }, noRenderer: { y: "ships nothing" } }],
};

test("head-to-head reader: unchecked records are not counted, and an entry with none checked gets a stated gap", () => {
  const r = build(config, read);
  const b = r.boards.find((x) => x.id === "2d");
  const valid = b.metrics.find((x) => x.entry === "ex" && x.area === "valid");
  assert.equal(valid.value, 1);
  assert.match(valid.shown, /1\/1 \(1 of 2 not checked\)/);
  const ey = b.rows.find((x) => x.entry === "ey");
  assert.deepEqual(ey.why.valid, ["no parser"]);
  assert.deepEqual(ey.why.size, ["ships nothing"]);
  assert.equal(r.runs[0].date, "2026-12-13");
  assert.match(toMarkdown(r, config.entries), /Entry Y: valid \(no parser\), .*renderer size \(ships nothing\)\./);
});

test("an entry the config does not label is an error", () => {
  assert.throws(() => build({ ...config, entries: { ex: { "2d": "X" } } }, read), /has no 2d label/);
});

test("the same results build to the same bytes, and the committed leaderboard is up to date", () => {
  assert.equal(toJson(build(config, read)), toJson(build(config, read)));
  const out = execFileSync(process.execPath, [join(HERE, "../build.mjs"), "--check"], { encoding: "utf8" });
  assert.match(out, /up to date/);
});
