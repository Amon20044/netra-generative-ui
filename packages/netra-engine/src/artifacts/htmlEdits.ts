/**
 * CRUD for generative UI: change a visual that is already on screen with small, exact edits instead of rewriting it.
 * The same idea as 3D scene patches, for HTML. Pure string work (no DOM), so it runs on any server, in Workers and in the browser.
 *
 * An edit is one of:
 * - `{ find, replace, all? }`: exact text replacement in the source (markup, CSS or script). `find` must occur exactly once
 *   (or set `all: true`). The most general edit: change a colour, a label, a number, a function.
 * - `{ op: "replace", id, html }`: replace the whole element that has `id="..."` (its tag included).
 * - `{ op: "inner", id, html }`: replace what is inside that element.
 * - `{ op: "text", id, text }`: set its text (escaped).
 * - `{ op: "remove", id }`: delete it.
 * - `{ op: "insert", id, where: "before" | "after" | "start" | "end", html }`: add markup next to or inside it.
 * - `{ op: "attr", id, name, value }`: set an attribute (`value: null` removes it).
 *
 * - `{ op: "lines", from, to, html, was? }`, `{ op: "insertLines", after, html }`, `{ op: "deleteLines", from, to, was? }`: work on numbered lines of
 *   the source as it was shown. All line edits in one batch use the same numbering and apply first.
 *
 * Edits apply in order, each to the result of the previous; a failed edit is skipped and reported, never half-applied.
 */

export type HtmlEdit =
  | { find: string; replace: string; all?: boolean; op?: "find" }
  | { op: "replace" | "inner"; id: string; html: string }
  | { op: "text"; id: string; text: string }
  | { op: "remove"; id: string }
  | { op: "insert"; id: string; where?: "before" | "after" | "start" | "end"; html: string }
  | { op: "attr"; id: string; name: string; value: string | number | boolean | null }
  | { op: "lines"; from: number; to?: number; html: string; was?: string }
  | { op: "insertLines"; after: number; html: string }
  | { op: "deleteLines"; from: number; to?: number; was?: string };

export interface HtmlEditReport {
  index: number;
  op: string;
  ok: boolean;
  message: string;
}

export interface HtmlEditResult {
  html: string;
  changed: boolean;
  report: HtmlEditReport[];
}

export const MAX_HTML_EDITS = 40;
const LINE_OPS = new Set(["lines", "insertLines", "deleteLines"]);
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "textarea", "title"]);

const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where the element with this id starts and ends: open tag, inner content and the end of its closing tag. Null when absent. */
export function locateElement(html: string, id: string): { start: number; openEnd: number; innerEnd: number; end: number; tag: string } | null {
  if (!id || /["'<>\s]/.test(id)) return null;
  const re = new RegExp(`<([a-zA-Z][\\w:-]*)\\b[^>]*?\\sid\\s*=\\s*(?:"${reEscape(id)}"|'${reEscape(id)}'|${reEscape(id)}(?=[\\s/>]))[^>]*>`, "g");
  // Markup-looking text inside scripts, styles and comments is not an element.
  const skip: Array<[number, number]> = [];
  const rawRe = /<!--[\s\S]*?-->|<(script|style|textarea|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
  for (let r = rawRe.exec(html); r; r = rawRe.exec(html)) {
    const openLen = r[0].startsWith("<!--") ? 0 : r[0].indexOf(">") + 1;
    skip.push([r.index + openLen, r.index + r[0].length]);
  }
  let m: RegExpExecArray | null = null;
  for (let c = re.exec(html); c; c = re.exec(html)) {
    const at = c.index;
    if (!skip.some(([a, b]) => at >= a && at < b)) { m = c; break; }
  }
  if (!m) return null;
  const tag = (m[1] ?? "").toLowerCase();
  const start = m.index, openEnd = m.index + m[0].length;
  if (VOID.has(tag) || /\/\s*>$/.test(m[0])) return { start, openEnd, innerEnd: openEnd, end: openEnd, tag };
  if (RAW.has(tag)) {
    const close = html.toLowerCase().indexOf(`</${tag}`, openEnd);
    if (close === -1) return null;
    const closeEnd = html.indexOf(">", close);
    return closeEnd === -1 ? null : { start, openEnd, innerEnd: close, end: closeEnd + 1, tag };
  }
  // Balance same-name tags, skipping comments and raw-text elements (scripts, styles) whose content is not markup.
  const scan = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)\b[^>]*?(\/?)>/g;
  scan.lastIndex = openEnd;
  let depth = 1;
  for (let t = scan.exec(html); t; t = scan.exec(html)) {
    if (t[0].startsWith("<!--")) continue;
    const name = (t[2] ?? "").toLowerCase();
    if (!t[1] && RAW.has(name)) {
      const close = html.toLowerCase().indexOf(`</${name}`, scan.lastIndex);
      if (close === -1) return null;
      scan.lastIndex = close;
      continue;
    }
    if (name !== tag) continue;
    if (t[1]) {
      depth--;
      if (depth === 0) return { start, openEnd, innerEnd: t.index, end: t.index + t[0].length, tag };
    } else if (!t[3]) depth++;
  }
  return null;
}

function countOf(haystack: string, needle: string): number {
  if (!needle) return 0;
  let n = 0;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) n++;
  return n;
}

/** The closest line of the source to a `find` that did not match (helps the model correct itself). */
function nearest(html: string, find: string): string {
  const words = find.split(/\W+/).filter((w) => w.length > 2).slice(0, 6);
  if (!words.length) return "";
  let best = "", score = 0;
  for (const line of html.split("\n")) {
    const s = words.reduce((n, w) => n + (line.includes(w) ? 1 : 0), 0);
    if (s > score) { score = s; best = line.trim(); }
  }
  return score ? best.slice(0, 160) : "";
}

function one(html: string, raw: unknown): { html: string; ok: boolean; op: string; message: string } {
  const e = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const op = typeof e.op === "string" ? e.op : typeof e.find === "string" ? "find" : "?";
  if (op === "find") {
    const find = String(e.find ?? ""), replace = String(e.replace ?? "");
    if (!find) return { html, ok: false, op, message: "find is empty" };
    const n = countOf(html, find);
    if (!n) { const near = nearest(html, find); return { html, ok: false, op, message: `the text to find is not in the source${near ? ` (closest line: ${JSON.stringify(near)})` : ""}` }; }
    if (n > 1 && !e.all) return { html, ok: false, op, message: `the text to find occurs ${n} times: add surrounding text to make it unique, or set "all": true` };
    return { html: e.all ? html.split(find).join(replace) : html.replace(find, () => replace), ok: true, op, message: `replaced ${e.all && n > 1 ? `${n} places` : "1 place"}` };
  }
  const id = typeof e.id === "string" ? e.id.trim().replace(/^#/, "") : "";
  if (!id) return { html, ok: false, op, message: `${op} needs an "id" (an element's id attribute)` };
  const at = locateElement(html, id);
  if (!at) return { html, ok: false, op, message: `there is no element with id="${id}"` };
  switch (op) {
    case "replace": return { html: html.slice(0, at.start) + String(e.html ?? "") + html.slice(at.end), ok: true, op, message: `replaced #${id}` };
    case "inner": return { html: html.slice(0, at.openEnd) + String(e.html ?? "") + html.slice(at.innerEnd), ok: true, op, message: `refilled #${id}` };
    case "text": return { html: html.slice(0, at.openEnd) + escapeText(String(e.text ?? "")) + html.slice(at.innerEnd), ok: true, op, message: `set the text of #${id}` };
    case "remove": return { html: html.slice(0, at.start) + html.slice(at.end), ok: true, op, message: `removed #${id}` };
    case "insert": {
      const where = e.where === "before" || e.where === "after" || e.where === "start" ? e.where : "end";
      const add = String(e.html ?? "");
      const pos = where === "before" ? at.start : where === "after" ? at.end : where === "start" ? at.openEnd : at.innerEnd;
      return { html: html.slice(0, pos) + add + html.slice(pos), ok: true, op, message: `inserted ${where} #${id}` };
    }
    case "attr": {
      const name = typeof e.name === "string" ? e.name.trim().toLowerCase() : "";
      if (!/^[a-z][\w:-]*$/.test(name) || /^on/.test(name)) return { html, ok: false, op, message: "attr needs a valid attribute name (event handlers are not allowed)" };
      let open = html.slice(at.start, at.openEnd);
      const attrRe = new RegExp(`\\s${reEscape(name)}(\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?(?=[\\s/>])`, "i");
      open = open.replace(attrRe, "");
      if (e.value !== null && e.value !== undefined && e.value !== false) {
        const v = e.value === true ? "" : `="${escapeAttr(String(e.value))}"`;
        open = open.replace(/\s*(\/?)>$/, (_m, slash: string) => ` ${name}${v}${slash ? " /" : ""}>`);
      }
      return { html: html.slice(0, at.start) + open + html.slice(at.openEnd), ok: true, op, message: `set ${name} on #${id}` };
    }
    default: return { html, ok: false, op, message: `unknown op "${op}" (use find/replace, or replace, inner, text, remove, insert, attr with an id)` };
  }
}

/** Apply edits in order. Accepts an array, `{ edits: [...] }`, or a single edit object. */
export function applyHtmlEdits(html: string, edits: unknown): HtmlEditResult {
  const list = Array.isArray(edits) ? edits : edits && typeof edits === "object" && Array.isArray((edits as { edits?: unknown }).edits) ? (edits as { edits: unknown[] }).edits : edits && typeof edits === "object" ? [edits] : [];
  let out = String(html ?? "");
  const report: HtmlEditReport[] = [];
  // Line edits first: their numbers refer to the source as it was shown.
  const capped = list.slice(0, MAX_HTML_EDITS);
  const lineOps = capped.map((raw, index) => ({ e: (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, index })).filter((x) => LINE_OPS.has(String(x.e.op)));
  if (lineOps.length) {
    const lines = out.replace(/\r\n?/g, "\n").split("\n");
    const spans: Array<{ lo: number; hi: number; cut: number; text: string[] | null; index: number; op: string }> = [];
    for (const { e, index } of lineOps) {
      const op = String(e.op), insert = op === "insertLines";
      const from = Math.floor(Number(insert ? e.after : e.from)), to = insert ? from : Math.floor(Number(e.to ?? e.from));
      const fail = (message: string) => report.push({ index, op, ok: false, message });
      if (!Number.isFinite(from) || !Number.isFinite(to) || from < (insert ? 0 : 1) || to < from || to > lines.length) { fail(`there are ${lines.length} lines`); continue; }
      if (!insert && typeof e.was === "string" && e.was.trim() && (lines[from - 1] ?? "").trim() !== e.was.trim()) { fail(`line ${from} is ${JSON.stringify((lines[from - 1] ?? "").trim().slice(0, 100))}, not what you expected`); continue; }
      const lo = insert ? from + 0.5 : from, hi = insert ? lo : to;
      if (spans.some((s) => lo <= s.hi && hi >= s.lo)) { fail("overlaps another line edit"); continue; }
      spans.push({ lo, hi, cut: insert ? 0 : to - from + 1, text: op === "deleteLines" ? null : String(e.html ?? e.text ?? "").replace(/\n$/, "").split("\n"), index, op });
    }
    for (const s of spans.sort((a, b) => b.lo - a.lo)) {
      lines.splice(s.cut ? s.lo - 1 : Math.floor(s.lo), s.cut, ...(s.text ?? []));
      report.push({ index: s.index, op: s.op, ok: true, message: `${s.cut ? `-${s.cut} ` : ""}${s.text ? `+${s.text.length}` : ""} line${(s.text?.length ?? s.cut) === 1 ? "" : "s"}`.trim() });
    }
    out = lines.join("\n");
  }
  capped.forEach((raw, index) => {
    if (LINE_OPS.has(String((raw as { op?: unknown } | null)?.op))) return;
    const r = one(out, raw);
    if (r.ok) out = r.html;
    report.push({ index, op: r.op, ok: r.ok, message: r.message });
  });
  if (list.length > MAX_HTML_EDITS) report.push({ index: MAX_HTML_EDITS, op: "limit", ok: false, message: `only the first ${MAX_HTML_EDITS} edits were applied` });
  return { html: out, changed: out !== html, report };
}

/** The ids a visual exposes for editing (so the model can target elements without reading every line). */
export function editableIds(html: string, max = 60): string[] {
  const ids: string[] = [];
  const re = /<[a-zA-Z][\w:-]*\b[^>]*?\sid\s*=\s*["']?([\w:-]+)/g;
  for (let m = re.exec(html); m && ids.length < max; m = re.exec(html)) { const id = m[1]; if (id && !ids.includes(id)) ids.push(id); }
  return ids;
}

/** What the model reads to edit visuals already in the chat: their ids, titles, element ids and source (bounded). */
export function visualEditingContext(visuals: Array<{ id: string; title?: string; html: string }>, maxChars = 14_000): string {
  if (!visuals.length) return "";
  const per = Math.max(2_000, Math.floor(maxChars / visuals.length));
  const blocks = visuals.map((v) => {
    // Numbered, so an edit can name lines; the numbers are not part of the text.
    const all = v.html.replace(/\r\n?/g, "\n").split("\n").map((l, i) => `${i + 1}| ${l}`).join("\n");
    const src = all.length > per ? `${all.slice(0, per)}\n<!-- …source truncated (${v.html.length} chars): use ids, or lines and text you can see above -->` : all;
    const ids = editableIds(v.html);
    return `--- visual id=${v.id}${v.title ? ` "${v.title.replace(/"/g, "'").slice(0, 60)}"` : ""}${ids.length ? `\nelement ids: ${ids.join(", ")}` : ""}\n${src}`;
  });
  return `VISUALS ALREADY IN THIS CHAT (generative UI on screen; change them in place instead of making a new one when the user asks to change, fix, extend or remove something in them):
To edit one, write <netra-ui edit="VISUAL_ID">[edits]</netra-ui> where edits is a JSON array of:
- {"find":"exact text from its source","replace":"new text"} (exact and unique; add "all":true to change every occurrence). Works on markup, CSS and script.
- {"op":"replace","id":"elementId","html":"..."} | {"op":"inner","id":"elementId","html":"..."} | {"op":"text","id":"elementId","text":"..."}
- {"op":"insert","id":"elementId","where":"before|after|start|end","html":"..."} | {"op":"remove","id":"elementId"} | {"op":"attr","id":"elementId","name":"class","value":"..."}
- {"op":"lines","from":3,"to":5,"html":"new lines","was":"text of line 3"} | {"op":"insertLines","after":5,"html":"..."} | {"op":"deleteLines","from":3,"to":4}: by the line numbers shown below ("12| " is the number, not part of the text). All line edits in one block use these same numbers.
Keep edits small and exact; copy find text character for character from the source below (without the line numbers). To delete a whole visual: <netra-ui edit="VISUAL_ID">[{"op":"delete"}]</netra-ui>.

${blocks.join("\n\n")}`;
}

/**
 * Find edits in a model reply, however they are wrapped: <edits>[...]</edits>, a ```json fence, a bare array, {"edits":[...]} or a single
 * edit object. Null when the reply carries no edits (then it may be a full rewrite, which the caller validates separately).
 */
export function extractEdits(text: string): unknown[] | null {
  const tagged = /<edits>([\s\S]*?)(?:<\/edits>|$)/i.exec(text)?.[1];
  const fenced = /```(?:json|javascript|js)?\s*([\s\S]*?)```/i.exec(text)?.[1];
  for (const raw of [tagged, fenced, text]) {
    const t = raw?.trim();
    if (!t || !/^[[{]/.test(t)) continue;
    let v: unknown;
    try { v = JSON.parse(t); } catch {
      // Models often put real line breaks and tabs inside JSON strings: escape them (inside strings only) and try once more.
      try { v = JSON.parse(t.replace(/"(?:\\.|[^"\\])*"/g, (q) => q.replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t"))); } catch { continue; }
    }
    if (Array.isArray(v)) return v.length && v.every((e) => e && typeof e === "object") ? v : null;
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (Array.isArray(o.edits)) return o.edits;
      if (typeof o.find === "string" || typeof o.op === "string") return [o];
    }
  }
  return null;
}

/** Markup tags that make a document a visual (not JSON, prose or a code dump). */
const MARKUP = /<(div|section|article|main|header|footer|nav|aside|svg|canvas|table|ul|ol|li|p|span|button|input|select|form|figure|h[1-6]|details|label|img|netra-ui)\b/gi;

/**
 * Is a repaired version still a visual of the same kind? Rejects what a reviewer sometimes returns by mistake: JSON (edits that were never
 * applied), a code fence, prose, or a stub that threw most of the visual away.
 */
export function isPlausibleRewrite(original: string, candidate: string): boolean {
  const c = candidate.trim();
  if (!c || /^(```|\{|\[|"edits")/.test(c)) return false;
  const visible = c.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "").replace(/<[^>]+>/g, " ");
  if (/^\s*[{[][\s\S]*"(find|replace|edits|op)"\s*:/.test(visible)) return false;
  const tags = (c.match(MARKUP) ?? []).length, before = (original.match(MARKUP) ?? []).length;
  if (tags === 0) return before === 0 && !/^(here|i |sure|okay|the )/i.test(c); // a visual must stay a visual; plain text only replaces plain text
  if (before >= 6 && tags < Math.max(2, before * 0.3)) return false; // most of the structure vanished
  return c.length >= Math.min(original.length * 0.25, 400);
}

