import type { GenerateText } from "../types/server.js";
import { applyHtmlEdits, extractEdits, isPlausibleRewrite } from "../artifacts/htmlEdits.js";
import { applyLineActions, look, numbered, parseAgentReply, toLines, type AgentReply } from "../artifacts/lineEdits.js";
import { sanitizeHtml } from "../sanitizer/sanitizeHtml.js";
import { htmlRepairCandidate } from "../review/repairCandidate.js";
import { runWithDeadline } from "../utils/deadline.js";
import { repairJson } from "../utils/repairJson.js";

/** The kit the reviewer may build with (what the frame already styles). */
const KIT_CHEATSHEET = `The frame already styles these (prefer them over custom CSS): nx-card, nx-stack (column), nx-row (wrapping row; nx-between, nx-nowrap), nx-fields (a row of equal, aligned form fields) > label.nx-field > span.nx-label (put <span class="nx-value">42%</span> inside it for a live readout) + control; nx-segment (segmented buttons, aria-pressed="true" on the chosen one); input.nx-switch; nx-stats > nx-stat > nx-stat-value + nx-stat-label; nx-badge with data-tone="good|warn|bad|info" (hugs its text); nx-kv (dl of label/value rows); nx-list (rows with hairlines); nx-meter style="--v:.4"; nx-track style="--v:.4" > span.nx-track-dot (a marker that travels inside its track); nx-btn, nx-btn-ghost, nx-h2, nx-h3, nx-muted, nx-grow; icons: <span class="nx-icon" data-icon="plane"></span>; spacing nx-gap-1..6, nx-mt-1..6 (4 8 12 16 24 32px); tokens var(--nx-fg|muted|primary|accent|border|surface|good|warn|bad). Bare select, range, checkbox, number inputs are styled too.`;

export const POLISH_SYSTEM = `You are a principal product designer and front-end engineer working as an agent on ONE interactive visual that sits inside a chat answer. You work in turns, like a coding agent in an editor: look at the pictures and the numbered source, edit lines, and your changes are then rendered in a real browser, every control is used, problems are measured, and you see the result on your next turn. A version reaches the reader only when it tests no worse and wins a blind side-by-side; until then your edits stay in a working copy you can keep fixing or revert.

Look at the pictures first, as a demanding person would. Judge:
1. Purpose: does it answer the request at a glance? One unmistakable hero. The most informative state first.
2. Alignment: shared edges and baselines, labels in one row level, equal control heights, numbers aligned.
3. Spacing: a steady rhythm (8/12/16/24), nothing jammed, nothing floating, no large dead areas, padding even on all sides.
4. Shape: badges hug their text; markers stay on their track; icons point the right way (the "plane" icon is drawn pointing up-right: rotate it 45deg to fly right); no card inside a card inside a card; no needless borders.
5. Type: a clear scale from 12px muted labels to a 40-56px hero number (unit small beside it), tabular figures, two weights, sentence case.
6. Colour: neutral surfaces with hairlines; the accent marks the hero, the current item and the primary action (at most one accent-filled tile); category colours labelled; green/amber/red only with meaning; text contrast of 4.5:1.
7. Controls: labelled, with a live value, comfortable (36px+), and every one REALLY works: it switches the data, recomputes the numbers and the drawing, or runs something. A control that does nothing is a defect.
8. Truth: no raw JSON or debug output, no placeholder, no NaN, numbers that agree with each other in every state.
9. Phone: reads well at 360px.
11. Balance and responsiveness: columns end on one line, figures are one block (label with value), a legend lists only drawn series, axis ticks are round, a number never wraps away from its unit; it works at 360, 540 and 720px.
10. Form: data is drawn in its natural form (a trend as a smooth line or area, shares as a segmented bar or ring, time as blocks on an axis, a journey as an arc), not text in boxes. A generic row of identical label/value boxes, or an icon tile + title + boxes, is a design defect: recompose it.
Anything on that list you can see is wrong is a defect, whether or not it was measured. Fix the biggest first, several per turn. Improve the composition, not just the pixels, but keep the idea, all the content, every control and all behaviour. Figures, names, dates and formulas are facts from the answer: never change, invent or "improve" them (the prose beside the visual quotes them); a version that does is refused. Never delete something to make a warning go away (raw JSON dumps and duplicates excepted). Do not add decoration, gradients, glows, emoji or extra text.

${KIT_CHEATSHEET}

The sandbox has NO network, NO storage and NO alert/confirm/prompt. Keep every id the script uses. Never hide overflow to conceal a problem.

YOUR TOOLS (tags with raw text inside, no escaping; use as many as you need in one turn; line numbers are those shown to you THIS turn, so edits in one turn never shift each other):
<edit from="12" to="14">new lines that replace lines 12-14</edit>
<insert after="20">new lines</insert>   (after="0" = at the top)
<delete from="30" to="31"/>
<replace><find>exact text, unique in the source</find><with>new text</with></replace>   (<replace all> for every occurrence)
<element op="attr" id="x" name="data-tone" value="good"/>   (op: attr, text, inner, replace, remove, insert with where="before|after|start|end"; markup goes inside the tag)
<write>the complete fragment: one <style>, the markup, one <script></write>   (only when most of it must be restructured)
<read from="40" to="90"/>  <grep>text</grep>   (when part of the source is not shown; you get the answer before the test)
<revert/>   (throw the working copy away, back to the last kept version)
<done verdict="ship">why</done>   (you would be proud to show it exactly as it is and nothing measured is left: 90 or more)
<done verdict="stuck">why</done>

START EVERY TURN WITH, on two lines:
<review>{"score":0-100,"defects":["short, concrete, biggest first (max 6)"]}</review>   (of what you see now, before this turn's edits)
<say>one short first-person sentence about what you are doing this turn</say>
then your tools. Nothing else.`;

export const JUDGE_SYSTEM = `You compare two renderings of the same interactive visual, A and B, and choose the one a demanding product designer would ship. Judge what is visible: clarity at a glance, a clear hero, data drawn in its natural form rather than text in boxes, the more crafted and designed composition, alignment, even spacing, hierarchy, legibility, correct and complete content, controls that look usable, phone layout. A version that lost content or a control, shows raw data, is cut off, overlaps, or is emptier loses. A cosmetic change without a benefit is a tie. Ignore which one is longer or has more decoration.
Reply with ONLY this JSON: {"better":"A"|"B"|"tie","why":"one short sentence"}`;

const IMG = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/;
export interface PolishShot { what?: string; src?: string }
/** Only real, bounded images reach the model. */
export const cleanShots = (shots: unknown, max = 3): Array<{ what: string; src: string }> =>
  (Array.isArray(shots) ? (shots as PolishShot[]) : []).filter((s) => s && typeof s.src === "string" && s.src.length < 900_000 && IMG.test(s.src)).slice(0, max).map((s) => ({ what: String(s.what ?? "").replace(/[^\w ()%,.-]/g, "").slice(0, 60), src: s.src! }));

export interface PolishInput {
  /** The working copy. */
  html: string;
  query: string;
  issues: Array<{ rule?: string; severity?: string; message?: string; at?: string }>;
  shots?: unknown;
  layout?: string;
  pass: number;
  rounds: number;
  /** What happened on the earlier turns, oldest first. */
  transcript?: string[];
  /** The working copy has edits that were tested but not kept. */
  uncommitted?: boolean;
}

export interface PolishReply {
  html: string;
  changed: boolean;
  revert: boolean;
  done?: { verdict: "ship" | "stuck"; note?: string };
  score?: number;
  defects: string[];
  say?: string;
  /** What each tool did: "edit 12-14: -3 +5". */
  did: string[];
  failed: string[];
  sighted: boolean;
  calls: number;
}

/** Up to this much source is shown whole; beyond it, the parts that matter (the agent reads or greps for the rest). */
const WHOLE = 26_000;

function shownSource(html: string, issues: PolishInput["issues"]): string {
  if (html.length <= WHOLE) return numbered(html);
  const lines = html.split("\n"), n = lines.length;
  const ranges: Array<[number, number]> = [[1, Math.min(60, n)], [Math.max(1, n - 50), n]];
  for (const i of issues) {
    const key = /[#.]([\w-]{2,})\s*$/.exec(String(i.at ?? ""))?.[1];
    if (!key) continue;
    lines.forEach((l, k) => { if (l.includes(key) && ranges.length < 24) ranges.push([Math.max(1, k - 2), Math.min(n, k + 5)]); });
  }
  return `${numbered(html, ranges, 300)}\n(${n} lines, ${html.length} characters in all: use <read> or <grep> for the rest)`;
}

/**
 * One turn of the design agent: it sees the numbered source, the pictures and what was measured, and edits by line. Reading and searching are
 * answered inside the turn (up to three model calls), and edits that did not apply are reported back so it can correct itself. The browser loop
 * then renders and tests the working copy.
 */
export async function polishOnce(input: PolishInput, o: { generateText: GenerateText; sanitize: Parameters<typeof sanitizeHtml>[1]; timeoutMs: number; abortSignal?: AbortSignal }): Promise<PolishReply> {
  const shots = cleanShots(input.shots);
  const source = toLines(input.html);
  const list = input.issues.slice(0, 24).map((i) => `- [${i.severity === "error" ? "error" : "warn"}] ${String(i.rule ?? "issue")}: ${String(i.message ?? "").slice(0, 260)}${i.at ? ` {${String(i.at).slice(0, 80)}}` : ""}`);
  const head = [
    `Reader's request: ${input.query.slice(0, 600)}`,
    `Turn ${input.pass} of up to ${input.rounds}.${input.uncommitted ? " The source below is your WORKING COPY: its last test was not good enough to keep (see below)." : input.pass > 1 ? " The source below is the version the reader sees now." : ""}`,
    input.transcript?.length ? `What happened so far:\n${input.transcript.slice(-8).map((t) => `- ${String(t).slice(0, 420)}`).join("\n")}` : "",
    shots.length ? `Pictures attached (of exactly this source), in order: ${shots.map((s, i) => `${i + 1}) ${s.what}`).join("; ")}.` : "No pictures are available to you: judge from the layout map.",
    list.length ? `Measured in a real browser:\n${list.join("\n")}` : "Nothing measurable is wrong. Judge the design itself.",
    input.layout ? `Layout map (x y width x height, in px):\n${input.layout.slice(0, 6000)}` : "",
    `Source, with line numbers:\n${shownSource(source, input.issues)}`,
  ].filter(Boolean).join("\n\n");

  let asked = "", did: string[] = [], failed: string[] = [], calls = 0;
  let last: AgentReply | null = null;
  const deadline = Date.now() + o.timeoutMs;
  for (let call = 0; call < 3; call++) {
    const left = deadline - Date.now();
    if (call > 0 && left < 12_000) break;
    const text = await runWithDeadline((signal) => Promise.resolve(o.generateText({ system: POLISH_SYSTEM, prompt: asked ? `${head}\n\n${asked}` : head, temperature: 0.35, abortSignal: signal, ...(shots.length ? { images: shots.map((s) => s.src) } : {}) })), Math.max(1_000, left), "Review", o.abortSignal).catch((e) => { if (call === 0) throw e; return ""; });
    if (!text.trim()) break;
    calls++;
    const reply = parseAgentReply(text);
    // Any model may still answer in JSON edits or a bare fragment: accept those too.
    if (!reply.actions.length && !reply.looks.length && !reply.done && !reply.revert) {
      const body = text.replace(/<(review|say)>[\s\S]*?<\/\1>/gi, "").replace(/<\/?html>/gi, "").trim();
      const edits = extractEdits(body);
      if (edits) { const r = applyHtmlEdits(source, edits); if (r.changed) reply.actions.push({ tool: "write", html: r.html }); }
      else if (/<(div|section|style|article|main)\b/i.test(body)) { const c = htmlRepairCandidate(input.html, body, o.sanitize); if (c.html !== input.html) reply.actions.push({ tool: "write", html: c.html }); }
    }
    last = last ? { ...reply, ...(reply.score === undefined && last.score !== undefined ? { score: last.score } : {}), defects: reply.defects.length ? reply.defects : last.defects, ...(reply.say ? {} : last.say ? { say: last.say } : {}) } : reply;
    const common = () => ({ ...(last!.score !== undefined ? { score: last!.score } : {}), defects: last!.defects, ...(last!.say ? { say: last!.say } : {}), did, failed, sighted: shots.length > 0, calls });
    if (reply.revert && !reply.actions.length) return { html: input.html, changed: false, revert: true, ...common() };
    if (reply.actions.length) {
      const r = applyLineActions(source, reply.actions);
      did = r.report.filter((x) => x.ok).map((x) => x.message);
      failed = r.report.filter((x) => !x.ok).map((x) => x.message);
      const clean = r.changed ? sanitizeHtml(r.html, o.sanitize).html : source;
      if (r.changed && clean !== source && isPlausibleRewrite(input.html, clean)) return { html: clean, changed: true, revert: false, ...(reply.done ? { done: reply.done } : {}), ...common() };
      asked = `Your last edits were NOT applied:\n${(failed.length ? failed : ["the result was not a complete visual any more"]).slice(0, 6).map((f) => `- ${f}`).join("\n")}\nThe source above is unchanged. Edit again by line number, or <write> the complete fragment.`;
      continue;
    }
    if (reply.looks.length) { asked = `You asked to look:\n${look(source, reply.looks)}\n\nNow make your edits.`; continue; }
    if (!reply.done && !reply.revert) { failed = ["the reply used none of the tools"]; asked = "Your last reply used none of the tools, so nothing happened. Use <edit>, <insert>, <delete>, <replace> or <write> now, or <done>."; continue; }
    return { html: input.html, changed: false, revert: reply.revert, ...(reply.done ? { done: reply.done } : {}), ...common() };
  }
  return { html: input.html, changed: false, revert: false, defects: last?.defects ?? [], ...(last?.score !== undefined ? { score: last.score } : {}), ...(last?.say ? { say: last.say } : {}), did, failed: failed.length ? failed : ["no usable edits"], sighted: shots.length > 0, calls };
}

export interface JudgeSide { shots?: unknown; issues?: Array<{ message?: string; severity?: string }>; layout?: string }

/** A blind side-by-side: the order is shuffled, so the judge cannot favour "the new one". Needs pictures of both. */
export async function judgePair(input: { query: string; before: JudgeSide; after: JudgeSide }, o: { generateText: GenerateText; timeoutMs: number; abortSignal?: AbortSignal; flip?: boolean }): Promise<{ winner: "before" | "after" | "tie"; reason?: string } | null> {
  const before = cleanShots(input.before?.shots), after = cleanShots(input.after?.shots);
  if (!before.length || !after.length) return null;
  const n = Math.min(before.length, after.length);
  const flip = o.flip ?? Math.random() < 0.5;
  const [a, b] = flip ? [after, before] : [before, after];
  const notes = (s: JudgeSide) => (s.issues ?? []).filter((i) => i?.severity !== "info" && typeof i?.message === "string").slice(0, 6).map((i) => `  - ${String(i.message).slice(0, 140)}`).join("\n") || "  none";
  const [na, nb] = flip ? [notes(input.after), notes(input.before)] : [notes(input.before), notes(input.after)];
  const prompt = `Reader's request: ${input.query.slice(0, 500)}\n\nPictures ${1} to ${n}: version A (${a.slice(0, n).map((s) => s.what).join("; ")}). Pictures ${n + 1} to ${2 * n}: version B (same order).\n\nMeasured problems left in A:\n${na}\nMeasured problems left in B:\n${nb}`;
  const text = await runWithDeadline((signal) => Promise.resolve(o.generateText({ system: JUDGE_SYSTEM, prompt, temperature: 0, abortSignal: signal, images: [...a.slice(0, n), ...b.slice(0, n)].map((s) => s.src) })), o.timeoutMs, "Judge", o.abortSignal);
  const parsed = repairJson<{ better?: unknown; why?: unknown }>(text, { expect: "object" });
  if (!parsed.ok || !parsed.value) return null;
  try {
    const j = parsed.value;
    const pick = String(j.better ?? "").trim().toUpperCase();
    if (pick !== "A" && pick !== "B" && pick !== "TIE") return null;
    const winner = pick === "TIE" ? "tie" : (pick === "A") === flip ? "after" : "before";
    return { winner, ...(typeof j.why === "string" ? { reason: j.why.slice(0, 200).replace(/\b(version )?A\b/g, "one").replace(/\b(version )?B\b/g, "the other") } : {}) };
  } catch { return null; }
}
