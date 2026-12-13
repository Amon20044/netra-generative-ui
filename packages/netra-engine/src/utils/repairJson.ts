/**
 * Tolerant JSON for model output. Models wrap JSON in prose or code fences,
 * use single quotes, leave trailing commas and comments, forget commas or
 * quotes around keys, write Python literals, and get cut off mid-object.
 * `repairJson` reads all of that with one forgiving recursive-descent pass,
 * returns the value plus a plain list of what it fixed, and never throws.
 *
 * Valid JSON takes the fast path (`JSON.parse`), so behaviour on well-formed
 * input is unchanged. Keys are defined as own properties, exactly like
 * `JSON.parse`, so a `"__proto__"` key cannot change an object's prototype.
 */

export interface RepairResult<T = unknown> {
  ok: boolean;
  value: T | undefined;
  /** What was repaired, in plain words. Empty when the input was valid JSON. */
  fixes: string[];
  /** True when the input ended before the JSON closed (streamed or cut-off output). */
  truncated: boolean;
  error?: string;
}

export interface RepairOptions {
  /** Only accept this top-level shape. Default "any". */
  expect?: "object" | "array" | "any";
  /** Inputs longer than this are rejected. Default 8 MB. */
  maxLength?: number;
  /** Nesting limit. Default 256. */
  maxDepth?: number;
}

const MISSING = Symbol("missing");
type Parsed = unknown | typeof MISSING;

const CLOSERS: Record<string, string> = { '"': '"', "'": "'", "`": "`", "“": "”", "‘": "’", "”": "”", "’": "’" };
const BARE = /[A-Za-z0-9_$\-.+]/;

class Reader {
  i = 0;
  truncated = false;
  readonly fixes = new Set<string>();
  constructor(readonly s: string, readonly maxDepth: number) {}

  get eof() { return this.i >= this.s.length; }
  fix(what: string) { this.fixes.add(what); }

  /** Whitespace plus `//`, `/* *\/` and `#` comments (JSON has none of these outside strings). */
  skip() {
    const s = this.s;
    while (this.i < s.length) {
      const c = s[this.i]!;
      if (c === " " || c === "\n" || c === "\r" || c === "\t" || c === "﻿" || c === " " || c === "​") { this.i++; continue; }
      if (c === "/" && s[this.i + 1] === "/") { this.fix("removed comments"); while (this.i < s.length && s[this.i] !== "\n") this.i++; continue; }
      if (c === "/" && s[this.i + 1] === "*") {
        this.fix("removed comments");
        const end = s.indexOf("*/", this.i + 2);
        this.i = end < 0 ? s.length : end + 2;
        continue;
      }
      if (c === "#") { this.fix("removed comments"); while (this.i < s.length && s[this.i] !== "\n") this.i++; continue; }
      break;
    }
  }

  value(depth: number): Parsed {
    if (depth > this.maxDepth) throw new Error("JSON is nested too deeply");
    for (;;) {
      this.skip();
      if (this.eof) { this.truncated = true; return MISSING; }
      const c = this.s[this.i]!;
      if (c === "{") return this.object(depth);
      if (c === "[") return this.array(depth);
      if (c in CLOSERS) return this.string();
      if (c === "-" || c === "+" || c === "." || (c >= "0" && c <= "9")) {
        const n = this.number();
        if (n !== MISSING) return n;
        continue;
      }
      if (/[A-Za-z_$]/.test(c)) return this.word();
      // A stray character (for example an ellipsis or a stray fence): skip it and read on.
      this.fix("skipped stray characters");
      this.i++;
    }
  }

  object(depth: number): Record<string, unknown> {
    this.i++;
    const out: Record<string, unknown> = {};
    for (;;) {
      this.skip();
      if (this.eof) { this.truncated = true; this.fix("closed an unfinished object"); return out; }
      const c = this.s[this.i]!;
      if (c === "}") { this.i++; return out; }
      if (c === "]") { this.i++; this.fix("fixed a mismatched bracket"); return out; }
      if (c === ",") { this.i++; this.fix("removed extra commas"); continue; }
      const start = this.i;
      const key = this.key();
      if (key === undefined) { if (this.i === start) this.i++; this.fix("skipped stray characters"); continue; }
      this.skip();
      if (this.eof) { this.truncated = true; this.fix("dropped an unfinished field"); return out; }
      const sep = this.s[this.i]!;
      if (sep === ":" || sep === "=") { if (sep === "=") this.fix("replaced = with :"); this.i++; }
      else if (sep === "," || sep === "}") { this.fix("dropped a field with no value"); continue; }
      else this.fix("added missing colons");
      this.skip();
      if (this.eof) { this.truncated = true; this.fix("dropped an unfinished field"); return out; }
      const next = this.s[this.i]!;
      if (next === "," || next === "}") { this.fix("dropped a field with no value"); continue; }
      const v = this.value(depth + 1);
      if (v === MISSING) { this.fix("dropped an unfinished field"); return out; }
      Object.defineProperty(out, key, { value: v, enumerable: true, writable: true, configurable: true });
      this.skip();
      if (this.eof) { this.truncated = true; this.fix("closed an unfinished object"); return out; }
      const after = this.s[this.i]!;
      if (after === ",") { this.i++; continue; }
      if (after === "}") { this.i++; return out; }
      if (after === "]") { this.i++; this.fix("fixed a mismatched bracket"); return out; }
      this.fix("added missing commas");
    }
  }

  array(depth: number): unknown[] {
    this.i++;
    const out: unknown[] = [];
    for (;;) {
      this.skip();
      if (this.eof) { this.truncated = true; this.fix("closed an unfinished list"); return out; }
      const c = this.s[this.i]!;
      if (c === "]") { this.i++; return out; }
      if (c === "}") { this.i++; this.fix("fixed a mismatched bracket"); return out; }
      if (c === ",") { this.i++; this.fix("removed extra commas"); continue; }
      const v = this.value(depth + 1);
      if (v === MISSING) { this.fix("closed an unfinished list"); return out; }
      out.push(v);
      this.skip();
      if (this.eof) { this.truncated = true; this.fix("closed an unfinished list"); return out; }
      const after = this.s[this.i]!;
      if (after === ",") { this.i++; continue; }
      if (after === "]") { this.i++; return out; }
      if (after === "}") { this.i++; this.fix("fixed a mismatched bracket"); return out; }
      this.fix("added missing commas");
    }
  }

  key(): string | undefined {
    const c = this.s[this.i]!;
    if (c in CLOSERS) return this.string(true);
    let end = this.i;
    while (end < this.s.length && !/[\s:=,{}[\]"']/.test(this.s[end]!)) end++;
    if (end === this.i) return undefined;
    const k = this.s.slice(this.i, end);
    this.i = end;
    this.fix("quoted bare keys");
    return k;
  }

  /** A quoted string in any quote style; repairs raw control characters, bad escapes, unescaped inner quotes and a missing close. */
  string(inKey = false): string {
    const s = this.s;
    const open = s[this.i]!;
    const close = CLOSERS[open]!;
    if (open !== '"') this.fix(open === "'" ? "replaced single quotes" : "replaced non-JSON quotes");
    this.i++;
    let out = "";
    while (this.i < s.length) {
      const c = s[this.i]!;
      if (c === "\\") {
        const e = s[this.i + 1];
        if (e === undefined) { this.i++; break; }
        const simple: Record<string, string> = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
        if (e in simple) { out += simple[e]; this.i += 2; continue; }
        if (e === "u" && /^[0-9a-fA-F]{4}$/.test(s.slice(this.i + 2, this.i + 6))) { out += String.fromCharCode(parseInt(s.slice(this.i + 2, this.i + 6), 16)); this.i += 6; continue; }
        if (e === "x" && /^[0-9a-fA-F]{2}$/.test(s.slice(this.i + 2, this.i + 4))) { out += String.fromCharCode(parseInt(s.slice(this.i + 2, this.i + 4), 16)); this.i += 4; this.fix("fixed invalid escapes"); continue; }
        if (e === "\n") { this.i += 2; this.fix("fixed invalid escapes"); continue; }
        out += e; this.i += 2; this.fix("fixed invalid escapes");
        continue;
      }
      if (c === close || (open === '"' && c === "”")) {
        // A real closing quote is followed by structure. Anything else means the model forgot to escape a quote inside the text.
        if (!inKey && (open === '"' || open === "'")) {
          let j = this.i + 1;
          while (j < s.length && (s[j] === " " || s[j] === "\t")) j++;
          const n = s[j];
          const structural = n === undefined || n === "," || n === "}" || n === "]" || n === ":" || n === "\n" || n === "\r" || n === "/" || n === "#" || (n === c && j > this.i + 1);
          if (!structural) { out += c; this.i++; this.fix("escaped quotes inside text"); continue; }
        }
        this.i++;
        return out;
      }
      if (c === "\n" || c === "\r" || c === "\t") this.fix("escaped raw line breaks in text");
      out += c;
      this.i++;
    }
    this.truncated = true;
    this.fix("closed an unfinished string");
    return out;
  }

  number(): Parsed {
    const s = this.s;
    const start = this.i;
    const m = /^[+-]?(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(s.slice(this.i, this.i + 64));
    if (!m) {
      // "-Infinity", "-", "+" and similar.
      if (/^[+-]?Infinity/.test(s.slice(this.i, this.i + 9))) { this.i += s[this.i] === "-" || s[this.i] === "+" ? 9 : 8; this.fix("replaced non-finite numbers with null"); return null; }
      this.i++;
      if (!this.eof) this.fix("skipped stray characters");
      return MISSING;
    }
    let text = m[0];
    this.i += text.length;
    // Units or words glued to a number ("12px", "45deg"): keep the whole token as text; schema coercion reads the number back out.
    if (this.i < s.length && /[A-Za-z%_]/.test(s[this.i]!) && !/^0[xX]/.test(text)) {
      while (this.i < s.length && BARE.test(s[this.i]!)) this.i++;
      this.fix("quoted bare words");
      return s.slice(start, this.i);
    }
    if (this.eof && /[eE.+-]$/.test(text)) this.truncated = true;
    if (text.startsWith("+")) { text = text.slice(1); this.fix("normalized numbers"); }
    if (/^-?0[xX]/.test(text)) { this.fix("normalized numbers"); const n = parseInt(text, 16); return Number.isFinite(n) ? n : null; }
    const clean = text.replace(/[eE][+-]?$/, "").replace(/\.$/, "");
    if (clean !== text || /^-?\./.test(clean) || /^-?0\d/.test(clean)) this.fix("normalized numbers");
    const n = Number(clean.replace(/^(-?)\./, "$10."));
    return Number.isFinite(n) ? n : null;
  }

  word(): unknown {
    const s = this.s;
    let end = this.i;
    while (end < s.length && BARE.test(s[end]!)) end++;
    const w = s.slice(this.i, end);
    this.i = end;
    switch (w) {
      case "true": case "false": case "null": return w === "true" ? true : w === "false" ? false : null;
      case "True": case "TRUE": this.fix("replaced Python literals"); return true;
      case "False": case "FALSE": this.fix("replaced Python literals"); return false;
      case "None": case "NULL": case "nil": case "undefined": this.fix("replaced Python literals"); return null;
      case "NaN": case "Infinity": this.fix("replaced non-finite numbers with null"); return null;
    }
    // A cut-off literal at the very end ("tr", "fal", "nu").
    if (end >= s.length) {
      for (const [lit, v] of [["true", true], ["false", false], ["null", null]] as const) if (lit.startsWith(w)) { this.truncated = true; return v; }
    }
    this.fix("quoted bare words");
    // A bare word may run on as an unquoted sentence until structure.
    let stop = end;
    while (stop < s.length && !/[,}\]\n:]/.test(s[stop]!)) stop++;
    const tail = s.slice(end, stop).replace(/\s+$/, "");
    this.i = end + tail.length;
    return w + tail;
  }
}

/** Code-fenced JSON first, then each `{` / `[` start in order, so prose like "see [1]" before the payload is skipped. */
function candidates(text: string, expect: RepairOptions["expect"]): { start: number; end: number; fenced: boolean }[] {
  const out: { start: number; end: number; fenced: boolean }[] = [];
  const fence = /```[ \t]*([\w-]*)[^\n]*\n([\s\S]*?)(?:```|$)/g;
  for (let m: RegExpExecArray | null; (m = fence.exec(text)) && out.length < 4;) {
    const body = m[2]!;
    const lead = body.search(/\S/);
    if (lead >= 0 && /[{[]/.test(body[lead]!)) {
      const start = m.index + m[0].indexOf("\n") + 1 + lead;
      out.push({ start, end: m.index + m[0].length, fenced: true });
    }
  }
  const opener = expect === "object" ? /\{/g : expect === "array" ? /\[/g : /[{[]/g;
  let n = 0;
  for (let m: RegExpExecArray | null; (m = opener.exec(text)) && n < 12; n++) out.push({ start: m.index, end: text.length, fenced: false });
  return out;
}

function shapeOk(v: unknown, expect: RepairOptions["expect"]) {
  if (expect === "object") return !!v && typeof v === "object" && !Array.isArray(v);
  if (expect === "array") return Array.isArray(v);
  return v !== undefined;
}

export function repairJson<T = unknown>(input: unknown, options: RepairOptions = {}): RepairResult<T> {
  const expect = options.expect ?? "any";
  if (typeof input !== "string") {
    return shapeOk(input, expect) && input !== null && typeof input === "object"
      ? { ok: true, value: input as T, fixes: [], truncated: false }
      : { ok: false, value: undefined, fixes: [], truncated: false, error: "Expected JSON text" };
  }
  if (input.length > (options.maxLength ?? 8_000_000)) return { ok: false, value: undefined, fixes: [], truncated: false, error: "JSON text is too long" };
  const text = input.replace(/^﻿/, "").trim();
  if (!text) return { ok: false, value: undefined, fixes: [], truncated: false, error: "Empty response" };

  try {
    const direct = JSON.parse(text) as unknown;
    if (shapeOk(direct, expect)) return { ok: true, value: direct as T, fixes: [], truncated: false };
    // Double-encoded JSON: a string that is itself JSON.
    if (typeof direct === "string" && expect !== "any" && /^\s*[{[]/.test(direct)) {
      const inner = repairJson<T>(direct, options);
      if (inner.ok) return { ...inner, fixes: ["decoded double-encoded JSON", ...inner.fixes] };
    }
  } catch { /* repair below */ }

  // Pick the candidate that reads the longest span; nested starts inside it are skipped, and a fenced block wins outright.
  let lastError = "No JSON found";
  let best: { start: number; end: number; result: RepairResult<T> } | undefined;
  for (const c of candidates(text, expect)) {
    if (best && c.start >= best.start && c.start < best.end) continue;
    const reader = new Reader(text.slice(0, c.end).replace(/```\s*$/, ""), options.maxDepth ?? 256);
    reader.i = c.start;
    try {
      const v = reader.value(0);
      if (v === MISSING || !shapeOk(v, expect)) { lastError = "No complete JSON value"; continue; }
      if (c.fenced) reader.fix("removed code fences");
      let prefix = text.slice(0, c.start).trimEnd();
      if (c.fenced) prefix = prefix.replace(/```[^\n]*$/, "");
      if (prefix.trim() || reader.s.slice(reader.i).trim()) reader.fix("removed text around the JSON");
      const result: RepairResult<T> = { ok: true, value: v as T, fixes: [...reader.fixes], truncated: reader.truncated };
      if (c.fenced) return result;
      if (!best || reader.i - c.start > best.end - best.start) best = { start: c.start, end: reader.i, result };
    } catch (error) {
      lastError = error instanceof Error ? error.message : "Unreadable JSON";
    }
  }
  return best?.result ?? { ok: false, value: undefined, fixes: [], truncated: false, error: lastError };
}

/** `repairJson(...).value`, or `fallback` when nothing usable was found. */
export function parseLooseJson<T>(input: unknown, fallback: T, options: RepairOptions = {}): T {
  const r = repairJson<T>(input, options);
  return r.ok ? (r.value as T) : fallback;
}
