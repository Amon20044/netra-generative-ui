// Netra PartStream, grade step (optional). Two ways to grade the drawn pictures against each prompt's checklist:
//
//   --template           writes <run folder>/grades.template.json: one blank entry per drawn picture, for a person to fill in
//                        ("yes", "partly" or "no" per checklist item, plus 1-5 for recognisable and coherent).
//   --judge <model id>   asks a vision model on an OpenAI-compatible endpoint (PARTSTREAM_JUDGE_BASE_URL, else the run endpoint).
//                        Each picture is shown alone with the prompt and checklist, never beside another system's answer.
//                        The judge model is required and recorded, answers are cached in <run folder>/judge/<model>/, and a
//                        failed or rate-limited call stops the run: there is no fallback to another model.
//
// Either way the scores are written to <run folder>/grades.json by --score, which reads the filled template or the judge cache.
// Scoring: yes = 1, partly = 0.5, no = 0, averaged over the checklist; a picture that did not draw scores 0.
//
// Usage: node grade.mjs --dir runs/<run folder> --template
//        node grade.mjs --dir runs/<run folder> --judge <model> [--effort medium] [--concurrency 3]
//        node grade.mjs --dir runs/<run folder> --score [--from template|judge/<model>]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { SETS } from "./prompts.mjs";
import { arg, endpoint } from "./lib.mjs";

const DIR = resolve(String(arg("dir", "")));
if (!arg("dir") || !existsSync(join(DIR, "render.json"))) { console.error("--dir <run folder> with a render.json is required (run render.mjs first)"); process.exit(1); }
const render = JSON.parse(readFileSync(join(DIR, "render.json"), "utf8")).rows;
const promptOf = (id) => Object.values(SETS).flat().find((p) => p.id === id);
const VAL = { yes: 1, partly: 0.5, no: 0 };

export const SYSTEM = `You grade screenshots of 3D models made from a text request. Judge only the 3D object in the picture.
Ignore any buttons, toolbars, captions, labels, play icons or other on-screen text: they are not part of the model.
For each checklist item say "yes" if a person can clearly see it, "partly" if it is there but wrong in shape, place or count, and "no" if it is missing or cannot be seen.
Then rate the whole picture:
- recognisable (1-5): would a person name the requested object without being told? 1 = no idea, 5 = immediately.
- coherent (1-5): do the parts connect the way the real thing does? 1 = scattered or floating pieces, 5 = every part attached in a believable place.
Be strict and literal. Answer in JSON only.`;

const schema = (items) => ({
  type: "object", additionalProperties: false, required: ["items", "recognisable", "coherent", "notes"],
  properties: {
    items: { type: "array", minItems: items.length, maxItems: items.length, items: { type: "object", additionalProperties: false, required: ["item", "seen"], properties: { item: { type: "string" }, seen: { type: "string", enum: ["yes", "partly", "no"] } } } },
    recognisable: { type: "integer", minimum: 1, maximum: 5 }, coherent: { type: "integer", minimum: 1, maximum: 5 }, notes: { type: "string" },
  },
});

if (process.argv.includes("--template")) {
  const rows = render.filter((r) => r.stage === "final").map((r) => {
    const p = promptOf(r.id);
    return { id: r.id, shot: r.shot, drawn: r.drawn, prompt: p?.prompt, items: (p?.items ?? []).map((item) => ({ item, seen: "" })), recognisable: null, coherent: null, notes: "" };
  });
  writeFileSync(join(DIR, "grades.template.json"), JSON.stringify({ grader: "", blind: "say whether you knew which system drew each picture", rows }, null, 1));
  console.log(`wrote ${join(DIR, "grades.template.json")}: fill "seen" with yes, partly or no, then run --score --from template`);
  process.exit(0);
}

const JUDGE = arg("judge", null);
if (JUDGE && JUDGE !== true) {
  const EFFORT = arg("effort", null), CONC = Math.max(1, Number(arg("concurrency", 3)));
  const base = String(process.env.PARTSTREAM_JUDGE_BASE_URL || endpoint().base).replace(/\/$/, "");
  const key = process.env.PARTSTREAM_JUDGE_API_KEY || endpoint().key;
  const CACHE = join(DIR, "judge", JUDGE.replace(/[^a-zA-Z0-9.-]+/g, "_"));
  mkdirSync(CACHE, { recursive: true });
  const ask = async (p, png) => {
    const body = {
      model: JUDGE, ...(EFFORT ? { reasoning_effort: EFFORT } : {}),
      response_format: { type: "json_schema", json_schema: { name: "grade", strict: true, schema: schema(p.items) } },
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: [
        { type: "text", text: `Request: ${p.prompt}\nChecklist:\n${p.items.map((x, i) => `${i + 1}. ${x}`).join("\n")}` },
        { type: "image_url", image_url: { url: `data:image/png;base64,${png.toString("base64")}` } },
      ] }],
    };
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await fetch(`${base}/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body) });
      const text = await res.text();
      if (res.ok) { const j = JSON.parse(text); return { grade: JSON.parse(j.choices[0].message.content), usage: j.usage ?? null }; }
      if (/usage_limit|quota/i.test(text)) throw new Error("the judge's usage limit was reached: stopping, no fallback");
      if (res.status < 500 && res.status !== 429) throw new Error(`judge HTTP ${res.status}`);
      await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
    }
    throw new Error("the judge failed after 4 tries: stopping, no fallback");
  };
  const queue = render.filter((r) => r.stage === "final" && r.drawn && !existsSync(join(CACHE, `${r.id}.json`)));
  console.log(`${queue.length} picture(s) to grade with ${JUDGE}${EFFORT ? ` (effort ${EFFORT})` : ""}`);
  await Promise.all(Array.from({ length: CONC }, async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      const p = promptOf(r.id), got = await ask(p, readFileSync(join(DIR, r.shot)));
      writeFileSync(join(CACHE, `${r.id}.json`), JSON.stringify({ judge: JUDGE, effort: EFFORT, at: new Date().toISOString(), usage: got.usage, grade: got.grade }, null, 1));
      console.log(`${r.id.padEnd(22)} recognisable ${got.grade.recognisable} coherent ${got.grade.coherent}`);
    }
  }));
  console.log(`cached in ${CACHE}: run --score --from judge/${JUDGE.replace(/[^a-zA-Z0-9.-]+/g, "_")}`);
  process.exit(0);
}

if (process.argv.includes("--score")) {
  const from = String(arg("from", "template"));
  const template = from === "template" ? JSON.parse(readFileSync(join(DIR, "grades.template.json"), "utf8")) : null;
  const gradeOf = template
    ? (id) => template.rows.find((r) => r.id === id && r.items.every((x) => x.seen in VAL)) ?? null
    : (id) => (existsSync(join(DIR, from, `${id}.json`)) ? JSON.parse(readFileSync(join(DIR, from, `${id}.json`), "utf8")).grade : null);
  // who graded, and whether they knew which system drew each picture: a person fills these in the template; a judge model is blind by design
  const grader = template ? template.grader || null : from.replace(/^judge\//, "");
  const blind = template ? (typeof template.blind === "boolean" ? template.blind : null) : true;
  const rows = render.filter((r) => r.stage === "final").map((r) => {
    const p = promptOf(r.id), g = r.drawn ? gradeOf(r.id) : null;
    const items = g ? g.items.reduce((a, x) => a + (VAL[x.seen] ?? 0), 0) / p.items.length : 0;
    return { id: r.id, drawn: r.drawn, graded: !!g || !r.drawn, items: +items.toFixed(3), recognisable: g?.recognisable ?? 0, coherent: g?.coherent ?? 0, asksMotion: !!p?.moves, moves: !!r.moves, notes: g?.notes ?? (r.drawn ? "" : "not drawn") };
  });
  const missing = rows.filter((r) => !r.graded).map((r) => r.id);
  if (missing.length) { console.error(`not graded yet: ${missing.join(", ")}`); process.exit(1); }
  const avg = (k) => +(rows.reduce((a, r) => a + r[k], 0) / rows.length).toFixed(3), motion = rows.filter((r) => r.asksMotion);
  const summary = { from, grader, blind, n: rows.length, drawn: rows.filter((r) => r.drawn).length, items: avg("items"), recognisable: avg("recognisable"), coherent: avg("coherent"), movesWhenAsked: `${motion.filter((r) => r.moves).length}/${motion.length}` };
  writeFileSync(join(DIR, "grades.json"), JSON.stringify({ summary, rows }, null, 1));
  console.log(JSON.stringify(summary, null, 1));
  process.exit(0);
}
console.error("give --template, --judge <model> or --score");
process.exit(1);
