// Netra leaderboard, scoring. Pure functions: no files, no network. build.mjs feeds them the measurements that
// sources.mjs reads from each benchmark's committed results.
//
// A measurement is one number for one entry:
//   { board, area, track, metric, entry, kind: "rate", value }    value is a share from 0 to 1, higher is better
//   { board, area, track, metric, entry, kind: "lower", value }   an amount such as seconds or tokens, lower is better
//   { board, area, track, metric, entry, kind: "gap", reason }    not measured, and why. Never scored; shown as a note
//
// Scoring, in three steps:
//   1. Metric score, 0 to 100. A rate scores value x 100. An amount scores best / value x 100, where best is the lowest
//      value any entry reached on the same board, track and metric. Twice as slow as the best scores 50.
//   2. Area score: the mean of the entry's metric scores in that area.
//   3. Board score: the mean of the entry's area scores. Every area counts the same. An area the entry was not measured
//      in is left out and listed, never filled with a guess.
// Amount scores compare entries inside one run. A score from one run is not comparable with a score from another.

/** The areas of each board, in display order. The definitions live here so every board is scored the same way. */
export const BOARDS = {
  "2d": {
    title: "Generative 2D UI",
    areas: [
      { id: "valid", label: "Valid", about: "answers that pass their own format's validator" },
      { id: "draws", label: "Draws", about: "answers that render in a browser without breaking" },
      { id: "complete", label: "Has what was asked", about: "items the prompt names that are present in the answer" },
      { id: "speed", label: "Speed", about: "time to the first drawable UI and to the finished answer" },
      { id: "tokens", label: "Tokens", about: "tokens the model reads and writes per answer, and the size of the same UI in each format" },
      { id: "size", label: "Renderer size", about: "gzipped bundle a page ships to draw the format" },
    ],
  },
  "3d": {
    title: "Generative 3D",
    areas: [
      { id: "draws", label: "Draws", about: "final pictures that render and are not blank" },
      { id: "complete", label: "Has what was asked", about: "checklist items a grader can see in the final picture" },
      { id: "motion", label: "Motion follows the request", about: "moves when the prompt asks for motion and stays still when it does not" },
      { id: "speed", label: "Speed", about: "time to the first part on screen, the whole scene and the finished answer" },
      { id: "tokens", label: "Tokens", about: "tokens the model reads and writes per answer, summed over every call" },
    ],
  },
};

const mean = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

/** Median of the finite numbers in xs, or null when there are none. */
export function median(xs) {
  const a = xs.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** Score every measurement (step 1). Returns new objects with a `score` field. */
export function scoreMeasurements(measurements) {
  const best = new Map();
  for (const m of measurements) {
    if (m.kind !== "lower") continue;
    const k = `${m.board}|${m.track}|${m.metric}`;
    best.set(k, Math.min(best.get(k) ?? Infinity, m.value));
  }
  return measurements.map((m) => {
    if (m.kind === "rate") {
      if (!(m.value >= 0 && m.value <= 1)) throw new RangeError(`${m.metric} for ${m.entry}: a rate must be between 0 and 1, got ${m.value}`);
      return { ...m, score: m.value * 100 };
    }
    if (m.kind === "lower") {
      if (!(m.value >= 0)) throw new RangeError(`${m.metric} for ${m.entry}: an amount must be 0 or more, got ${m.value}`);
      const b = best.get(`${m.board}|${m.track}|${m.metric}`);
      return { ...m, best: b, score: m.value === 0 ? 100 : (b / m.value) * 100 };
    }
    throw new TypeError(`${m.metric} for ${m.entry}: kind must be "rate" or "lower", got ${m.kind}`);
  });
}

/**
 * Build one board (steps 2 and 3). Entries are ranked by board score. Ties share a rank.
 * @returns {{ id, title, areas, rows: { entry, score, areas: Record<string, number|null>, measured, missing, rank }[], metrics }}
 */
export function scoreBoard(boardId, measurements) {
  const board = BOARDS[boardId];
  if (!board) throw new Error(`unknown board ${boardId}`);
  const known = new Set(board.areas.map((a) => a.id));
  const here = measurements.filter((m) => m.board === boardId);
  for (const m of here) if (!known.has(m.area)) throw new Error(`${m.metric}: area ${m.area} is not on the ${boardId} board`);
  const gaps = here.filter((m) => m.kind === "gap");
  const scored = scoreMeasurements(here.filter((m) => m.kind !== "gap"));
  const entries = [...new Set(scored.map((m) => m.entry))];
  const rows = entries.map((entry) => {
    const areas = {};
    for (const a of board.areas) areas[a.id] = round1(mean(scored.filter((m) => m.entry === entry && m.area === a.id).map((m) => m.score)));
    const have = board.areas.filter((a) => areas[a.id] != null);
    const missing = board.areas.filter((a) => areas[a.id] == null).map((a) => a.id);
    // why an area is missing, when a source said so
    const why = Object.fromEntries(missing.map((id) => [id, [...new Set(gaps.filter((g) => g.entry === entry && g.area === id).map((g) => g.reason))]]).filter(([, r]) => r.length));
    return { entry, score: round1(mean(have.map((a) => areas[a.id]))), areas, measured: have.length, missing, why };
  });
  rows.sort((a, b) => b.score - a.score || b.measured - a.measured || a.entry.localeCompare(b.entry));
  rows.forEach((r, i) => { r.rank = i && rows[i - 1].score === r.score ? rows[i - 1].rank : i + 1; });
  return { id: boardId, title: board.title, areas: board.areas, rows, metrics: scored };
}

/**
 * The combined board: one row per engine, the mean of its 2D and 3D board scores. `pairs` says which board entry stands
 * for an engine on each board, as [{ id, label, from: { "2d": entryId, "3d": entryId } }], because one engine can be
 * measured under different entries (a component prompt on 2D, a parts format on 3D). Board entries no pair uses are
 * listed on their own. Without pairs, entries with the same id on every board are combined. A row missing a board is
 * listed with the boards it lacks and is not ranked, because a missing board is not a zero and not a guess.
 */
export function combineBoards(boards, pairs = []) {
  const ids = [...new Set(boards.flatMap((b) => b.rows.map((r) => r.entry)))];
  const same = (id) => ({ id, from: Object.fromEntries(boards.map((b) => [b.id, id])) });
  const used = new Set(pairs.flatMap((p) => Object.values(p.from ?? {})));
  for (const p of pairs) if (!p.id || !p.from) throw new Error("a combined pair needs an id and a from map");
  const groups = [...pairs, ...ids.filter((id) => !used.has(id)).map(same)];
  const rows = groups.map((g) => {
    const per = Object.fromEntries(boards.map((b) => [b.id, b.rows.find((r) => r.entry === g.from[b.id])?.score ?? null]));
    const lacks = boards.filter((b) => per[b.id] == null).map((b) => b.id);
    return { entry: g.id, ...(g.label ? { label: g.label } : {}), from: g.from, boards: per, lacks, score: lacks.length ? null : round1(mean(Object.values(per))) };
  });
  const ranked = rows.filter((r) => r.score != null).sort((a, b) => b.score - a.score || a.entry.localeCompare(b.entry));
  ranked.forEach((r, i) => { r.rank = i && ranked[i - 1].score === r.score ? ranked[i - 1].rank : i + 1; });
  const unranked = rows.filter((r) => r.score == null).sort((a, b) => a.entry.localeCompare(b.entry));
  return { id: "combined", title: "Generative engine, 2D and 3D", rows: [...ranked, ...unranked] };
}
