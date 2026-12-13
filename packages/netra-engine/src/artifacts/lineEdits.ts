import { applyHtmlEdits } from "./htmlEdits.js";
import { repairJson } from "../utils/repairJson.js";

/**
 * Line-level control over a visual's source, the way a coding agent works on a file: read it with line numbers, search it, then create, replace
 * or delete lines. Pure string work.
 *
 * All line numbers in one batch refer to the source AS IT WAS SHOWN (the edits are applied bottom-up), so several edits never shift each other.
 * Overlapping edits are refused, and `was` (the text of the first line) catches an edit aimed at a stale copy.
 */
export type LineAction =
  | { tool: "edit"; from: number; to: number; text: string; was?: string }
  | { tool: "insert"; after: number; text: string; was?: string }
  | { tool: "delete"; from: number; to: number; was?: string }
  | { tool: "replace"; find: string; with: string; all?: boolean }
  | { tool: "element"; op: string; id: string; where?: string; name?: string; value?: string; html?: string }
  | { tool: "write"; html: string };

export type LookAction = { tool: "read"; from: number; to: number } | { tool: "grep"; pattern: string };

export interface ActionReport { tool: string; ok: boolean; message: string }

const splitLines = (html: string): string[] => html.replace(/\r\n?/g, "\n").split("\n");

/**
 * Give one-line or very long-line markup real lines to address (never inside script, style, pre or textarea, where a line break can matter), so line
 * tools work on any visual. Whitespace between block tags is not visible.
 */
export function toLines(html: string): string {
  if (!splitLines(html).some((l) => l.length > 240)) return html.replace(/\r\n?/g, "\n");
  return html
    .replace(/\r\n?/g, "\n")
    .split(/(<(?:script|style|pre|textarea)\b[\s\S]*?<\/(?:script|style|pre|textarea)\s*>)/i)
    .map((chunk, i) => {
      if (i % 2) return /^<style/i.test(chunk) ? chunk.replace(/\}(?=[^\s}])/g, "}\n").replace(/<\/style/i, "\n</style").replace(/\n{2,}/g, "\n") : chunk;
      return chunk.replace(/(<\/(?:div|section|article|header|footer|ul|ol|li|table|thead|tbody|tr|label|select|button|svg|g|p|h[1-6]|figure|details|form|nav|main)>)(?=<)/gi, "$1\n").replace(/(<(?:div|section|article|ul|ol|table|tbody|thead|tr|form|nav|main|svg)\b[^>]*>)(?=<)/gi, "$1\n");
    })
    .join("\n")
    .replace(/\n{2,}(?=<)/g, "\n")
    .replace(/^\n+|\n+$/g, "");
}

/** The source with line numbers. Long files show `ranges` (1-based, inclusive) with gaps marked. */
export function numbered(html: string, ranges?: Array<[number, number]>, maxLine = 600): string {
  const lines = splitLines(html);
  const show = ranges ? lines.map((_, i) => ranges.some(([a, b]) => i + 1 >= a && i + 1 <= b)) : null;
  const out: string[] = [];
  let gap = false;
  lines.forEach((l, i) => {
    if (show && !show[i]) { gap = true; return; }
    if (gap) { out.push("   ..."); gap = false; }
    out.push(`${String(i + 1).padStart(4)}| ${l.length > maxLine ? `${l.slice(0, maxLine)} …(+${l.length - maxLine} chars)` : l}`);
  });
  if (gap) out.push("   ...");
  return out.join("\n");
}

/** Answer read and grep requests. */
export function look(html: string, actions: LookAction[]): string {
  const lines = splitLines(html);
  return actions.slice(0, 8).map((a) => {
    if (a.tool === "read") {
      const from = Math.max(1, Math.floor(a.from) || 1), to = Math.min(lines.length, Math.floor(a.to) || from + 60);
      return from > lines.length ? `read ${from}-${to}: the file has ${lines.length} lines` : `read ${from}-${to}:\n${numbered(html, [[from, to]], 4000)}`;
    }
    const needle = a.pattern.slice(0, 120).toLowerCase();
    const hits = lines.map((l, i) => ({ l, i })).filter((x) => needle && x.l.toLowerCase().includes(needle)).slice(0, 24);
    return `grep ${JSON.stringify(a.pattern.slice(0, 120))}: ${hits.length ? `\n${hits.map((h) => `${String(h.i + 1).padStart(4)}| ${h.l.trim().slice(0, 200)}`).join("\n")}` : "no match"}`;
  }).join("\n\n");
}

/** Apply one batch. Line edits use the numbering of `html`; text and element edits follow. A failed action is skipped and reported. */
export function applyLineActions(html: string, actions: LineAction[]): { html: string; changed: boolean; report: ActionReport[] } {
  const report: ActionReport[] = [];
  const whole = [...actions].reverse().find((a): a is Extract<LineAction, { tool: "write" }> => a.tool === "write");
  if (whole) return { html: whole.html, changed: whole.html !== html, report: [{ tool: "write", ok: true, message: `wrote ${splitLines(whole.html).length} lines` }] };
  let lines = splitLines(html);
  const total = lines.length;
  const spans: Array<{ lo: number; hi: number; cut: number; text: string[] | null; label: string }> = [];
  for (const a of actions.slice(0, 60)) {
    if (a.tool !== "edit" && a.tool !== "insert" && a.tool !== "delete") continue;
    const insert = a.tool === "insert";
    const from = insert ? Math.floor(a.after) : Math.floor(a.from), to = insert ? from : Math.floor(a.to);
    const label = insert ? `insert after ${from}` : `${a.tool} ${from}${to !== from ? `-${to}` : ""}`;
    const fail = (message: string) => { report.push({ tool: a.tool, ok: false, message: `${label}: ${message}` }); };
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < (insert ? 0 : 1) || to > total || to < from) { fail(`there are ${total} lines`); continue; }
    if (a.was !== undefined && a.was.trim() && from >= 1 && (lines[from - 1] ?? "").trim() !== a.was.trim()) { fail(`line ${from} is ${JSON.stringify((lines[from - 1] ?? "").trim().slice(0, 100))}, not what you expected`); continue; }
    // An insertion sits between two lines; it only conflicts with an edit that swallows both.
    const lo = insert ? from + 0.5 : from, hi = insert ? from + 0.5 : to;
    if (spans.some((s) => lo <= s.hi && hi >= s.lo && !(insert && s.lo === s.hi && s.lo === lo))) { fail("overlaps another edit in this batch"); continue; }
    spans.push({ lo, hi, cut: insert ? 0 : to - from + 1, text: a.tool === "delete" ? null : splitLines(a.text.replace(/^\n|\n$/g, "")), label });
  }
  for (const s of [...spans].sort((x, y) => y.lo - x.lo)) {
    const at = s.cut ? s.lo - 1 : Math.floor(s.lo);
    lines = [...lines.slice(0, at), ...(s.text ?? []), ...lines.slice(at + s.cut)];
    report.push({ tool: s.label.split(" ")[0]!, ok: true, message: `${s.label}: ${s.cut ? `-${s.cut}` : ""}${s.text ? ` +${s.text.length}` : ""}`.trim() });
  }
  let out = lines.join("\n");
  for (const a of actions.slice(0, 60)) {
    if (a.tool === "replace") {
      const r = applyHtmlEdits(out, [{ find: a.find, replace: a.with, ...(a.all ? { all: true } : {}) }]);
      if (r.changed) out = r.html;
      report.push({ tool: "replace", ok: r.report[0]?.ok === true, message: `replace ${JSON.stringify(a.find.slice(0, 40))}: ${r.report[0]?.message ?? "nothing"}` });
    } else if (a.tool === "element") {
      const r = applyHtmlEdits(out, [{ op: a.op, id: a.id, ...(a.where ? { where: a.where } : {}), ...(a.name ? { name: a.name, value: a.value ?? "" } : {}), ...(a.html !== undefined ? { html: a.html, text: a.html } : {}) }]);
      if (r.changed) out = r.html;
      report.push({ tool: "element", ok: r.report[0]?.ok === true, message: `${a.op} #${a.id}: ${r.report[0]?.message ?? "nothing"}` });
    }
  }
  return { html: out, changed: out !== html, report };
}

const attr = (s: string, n: string): string | undefined => new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>/]+))`, "i").exec(s)?.slice(1).find((v) => v !== undefined);

export interface AgentReply {
  actions: LineAction[];
  looks: LookAction[];
  /** Throw the working copy away and go back to the last kept version. */
  revert: boolean;
  done?: { verdict: "ship" | "stuck"; note?: string };
  score?: number;
  defects: string[];
  /** What the agent says it is doing, one line. */
  say?: string;
}

/**
 * Read an agent's turn. The tools are tags with raw text inside (no JSON escaping, so code survives):
 * <say>..</say> <review>{json}</review> <read from="1" to="40"/> <grep>text</grep> <edit from="3" to="5" was="first line">..</edit>
 * <insert after="9">..</insert> <delete from="3" to="4"/> <replace><find>..</find><with>..</with></replace>
 * <element op="attr" id="x" name="class" value="y"/> <write>whole fragment</write> <revert/> <done verdict="ship">note</done>
 */
export function parseAgentReply(text: string): AgentReply {
  const r: AgentReply = { actions: [], looks: [], revert: false, defects: [] };
  // Tool bodies hold HTML, so each tool is matched up to ITS closing tag, longest-lived first: <write> owns everything inside it.
  let rest = text;
  const eat = (re: RegExp, f: (m: RegExpExecArray) => void) => { rest = rest.replace(re, (...args) => { const m = args.slice(0, args.findIndex((x) => typeof x === "number")) as unknown as RegExpExecArray; f(m); return " "; }); };
  eat(/<review>([\s\S]*?)<\/review>/i, (m) => {
    try {
      const j = (repairJson(m[1]!, { expect: "object" }).value ?? {}) as { score?: unknown; defects?: unknown };
      const n = Number(j.score);
      if (j.score !== undefined && j.score !== null && Number.isFinite(n)) r.score = Math.max(0, Math.min(100, Math.round(n)));
      if (Array.isArray(j.defects)) r.defects = j.defects.filter((d): d is string => typeof d === "string" && d.trim() !== "").map((d) => d.trim().slice(0, 180)).slice(0, 6);
    } catch { /* a broken review never blocks the work */ }
  });
  eat(/<say>([\s\S]*?)<\/say>/i, (m) => { r.say = m[1]!.replace(/\s+/g, " ").trim().slice(0, 160); });
  const unfence = (s: string) => s.replace(/^\s*```(?:html|css|js|javascript)?\s*\n([\s\S]*?)\n?```\s*$/i, "$1");
  eat(/<write>([\s\S]*?)(?:<\/write>|$)/i, (m) => { const html = unfence(m[1]!).trim(); if (html) r.actions.push({ tool: "write", html }); });
  eat(/<edit\b([^>]*)>([\s\S]*?)<\/edit>/gi, (m) => { const from = Number(attr(m[1]!, "from")), to = Number(attr(m[1]!, "to") ?? from), was = attr(m[1]!, "was"); r.actions.push({ tool: "edit", from, to, text: unfence(m[2]!), ...(was ? { was } : {}) }); });
  eat(/<insert\b([^>]*)>([\s\S]*?)<\/insert>/gi, (m) => { r.actions.push({ tool: "insert", after: Number(attr(m[1]!, "after")), text: unfence(m[2]!) }); });
  eat(/<delete\b([^>]*?)\/?>(?:\s*<\/delete>)?/gi, (m) => { const from = Number(attr(m[1]!, "from")); r.actions.push({ tool: "delete", from, to: Number(attr(m[1]!, "to") ?? from) }); });
  eat(/<replace\b([^>]*)>\s*<find>([\s\S]*?)<\/find>\s*<with>([\s\S]*?)<\/with>\s*<\/replace>/gi, (m) => { r.actions.push({ tool: "replace", find: m[2]!.replace(/^\n|\n$/g, ""), with: m[3]!.replace(/^\n|\n$/g, ""), ...(/\ball\b/i.test(m[1]!) ? { all: true } : {}) }); });
  eat(/<element\b([^>]*?)(?:\/>|>([\s\S]*?)<\/element>)/gi, (m) => { const a = m[1]!; r.actions.push({ tool: "element", op: attr(a, "op") ?? "", id: attr(a, "id") ?? "", ...(attr(a, "where") ? { where: attr(a, "where")! } : {}), ...(attr(a, "name") ? { name: attr(a, "name")! } : {}), ...(attr(a, "value") !== undefined ? { value: attr(a, "value")! } : {}), ...(m[2] !== undefined ? { html: m[2] } : {}) }); });
  eat(/<read\b([^>]*?)\/?>(?:\s*<\/read>)?/gi, (m) => { r.looks.push({ tool: "read", from: Number(attr(m[1]!, "from") ?? 1), to: Number(attr(m[1]!, "to") ?? 0) }); });
  eat(/<grep>([\s\S]*?)<\/grep>/gi, (m) => { r.looks.push({ tool: "grep", pattern: m[1]!.trim() }); });
  eat(/<revert\s*\/?>/i, () => { r.revert = true; });
  eat(/<done\b([^>]*?)(?:\/>|>([\s\S]*?)<\/done>)/i, (m) => { r.done = { verdict: attr(m[1]!, "verdict") === "stuck" ? "stuck" : "ship", ...(m[2]?.trim() ? { note: m[2].trim().slice(0, 200) } : {}) }; });
  return r;
}
