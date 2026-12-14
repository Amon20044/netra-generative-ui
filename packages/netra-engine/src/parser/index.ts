/** Streaming Netra protocol. No React, browser, server, or model dependencies. */
import { inferUi, type ParserCatalog } from "./inference.js";
import { JsonCursor } from "./json.js";
import { MarkdownContext, parseAttrs, TagLexer } from "./lexer.js";
export { closeJsonStructure } from "./json.js";
export { parseAttrs };
export type { ParserCatalog };

export const FLOW_OPEN = "<netra-ui";
export const FLOW_CLOSE = "</netra-ui>";
export type FlowBlockKind = "ui" | "template";
type Attrs = Record<string, string>;
export type FlowEvent =
  | { kind: "text"; delta: string }
  | { kind: "open"; block: FlowBlockKind; title: string; attrs: Attrs }
  | { kind: "body"; delta: string }
  | { kind: "close"; block: FlowBlockKind; reconciled: boolean; discarded?: boolean };

export type RecoveryCode =
  | "missing-use" | "missing-wrapper" | "missing-close" | "mismatched-close"
  | "repaired-json" | "invalid-json" | "unknown-component" | "invalid-props" | "unsafe-props"
  | "depth-limit" | "size-limit" | "tag-limit" | "incomplete-tag";
export interface FlowDiagnostic {
  code: RecoveryCode;
  /** Half-open span in UTF-16 code units of the model output, never its contents. */
  start: number;
  end: number;
  action: "promote" | "reconcile" | "preserve" | "discard";
}
export interface FlowParserOptions {
  maxDepth?: number;
  maxJsonChars?: number;
  maxTagChars?: number;
  maxDiagnostics?: number;
  catalog?: ParserCatalog;
  /** Disable when the user is asking for a literal JSON document. */
  recoverBare?: boolean;
  onDiagnostic?: (diagnostic: FlowDiagnostic) => void;
}
interface Block {
  name: FlowBlockKind;
  attrs: Attrs;
  start: number;
  emitted: boolean;
  discarded?: boolean;
}
interface Candidate {
  start: number;
  cursor: JsonCursor;
  raw: string;
  size: number;
  over: boolean;
  /** A renderer was explicitly selected. Its body can stream without waiting for schema inference. */
  direct: boolean;
}
type Mode = "text" | "head" | "json" | "tail" | "html" | "diagram";
const limit = (n: number | undefined, fallback: number, max: number, min = 1) =>
  Number.isFinite(n) ? Math.max(min, Math.min(max, Math.trunc(n!))) : fallback;

export class StreamingFlowParser {
  private mode: Mode = "text";
  private md = new MarkdownContext();
  private block?: Block;
  private candidate?: Candidate;
  private tag?: TagLexer;
  private rawHtml?: "script" | "style";
  private spaces = "";
  private offset = 0;
  private readonly maxDepth: number;
  private readonly maxJson: number;
  private readonly maxTag: number;
  private readonly maxReports: number;
  readonly diagnostics: FlowDiagnostic[] = [];
  /** Counts accepted code units and JSON cursor steps, independent of chunk boundaries. */
  readonly stats = { consumed: 0, jsonSteps: 0, peakBuffered: 0, diagnostics: 0 };

  constructor(private readonly options: FlowParserOptions = {}) {
    this.maxDepth = limit(options.maxDepth, 64, 256);
    this.maxJson = limit(options.maxJsonChars, 1_048_576, 8_000_000);
    this.maxTag = limit(options.maxTagChars, 16_384, 131_072, 16);
    this.maxReports = limit(options.maxDiagnostics, 32, 1024, 0);
  }

  get open(): boolean { return this.block !== undefined; }

  private report(code: RecoveryCode, start: number, action: FlowDiagnostic["action"], end = this.offset): void {
    const d = { code, start, end, action };
    this.stats.diagnostics++;
    if (this.diagnostics.length < this.maxReports) this.diagnostics.push(d);
    try { this.options.onDiagnostic?.(d); } catch { /* telemetry cannot interrupt a response */ }
  }

  private delta(out: FlowEvent[], kind: "text" | "body", text: string): void {
    if (!text || (kind === "body" && this.block?.discarded)) return;
    const last = out.at(-1);
    if (last?.kind === kind) last.delta += text;
    else out.push({ kind, delta: text });
  }

  private prose(out: FlowEvent[], text: string): void {
    for (let i = 0; i < text.length; i++) this.md.push(text[i]!);
    this.delta(out, "text", text);
  }

  private announce(out: FlowEvent[], fallback = "Visual"): void {
    const block = this.block!;
    if (block.emitted) return;
    block.emitted = true;
    const { attrs } = block;
    out.push({ kind: "open", block: block.name, title: (attrs.title ?? attrs["data-title"] ?? "").trim() || fallback, attrs });
  }

  private close(out: FlowEvent[], reconciled: boolean): void {
    const b = this.block;
    if (b) {
      if (reconciled) this.report("missing-close", b.start, "reconcile");
      if (b.emitted) out.push({ kind: "close", block: b.name, reconciled, ...(b.discarded && { discarded: true }) });
    }
    this.block = undefined;
    this.spaces = "";
    this.rawHtml = undefined;
    this.mode = "text";
    this.md.afterBlock();
  }

  private html(out: FlowEvent[]): void {
    this.announce(out);
    this.mode = "html";
    this.delta(out, "body", this.spaces);
    this.spaces = "";
  }

  private literal(out: FlowEvent[], text: string): void {
    if (this.mode === "tail") this.missingCloser(out);
    if (this.mode === "head") this.html(out);
    if (this.block) this.delta(out, "body", text);
    else this.prose(out, text);
  }

  private missingCloser(out: FlowEvent[]): void {
    const tail = this.spaces;
    this.close(out, true);
    this.prose(out, tail);
  }

  private handleTag(out: FlowEvent[], tag: TagLexer): void {
    const { raw, name, closing } = tag;
    const start = this.offset - raw.length;
    if (this.mode === "diagram") {
      this.delta(out, "body", raw);
      if (closing && name === "pre") this.close(out, false);
      return;
    }
    if (this.rawHtml) {
      if (closing && name === this.rawHtml) this.rawHtml = undefined;
      this.delta(out, "body", raw);
      return;
    }
    if (closing && (name === "ui" || name === "template")) {
      if (this.block) {
        if (this.mode === "head") this.html(out);
        if (this.mode === "tail") this.delta(out, this.block.emitted ? "body" : "text", this.spaces);
        if (this.block.name !== name) this.report("mismatched-close", start, "reconcile");
        this.close(out, false);
      }
      return; // stray protocol closer outside code
    }
    if (this.mode === "tail") this.missingCloser(out);
    if (!closing && (name === "ui" || name === "template")) {
      if (this.block) this.close(out, true);
      const attrs = parseAttrs(raw);
      this.block = { name, attrs, start, emitted: false };
      const empty = /\/\s*>$/.test(raw);
      if (name === "template" || empty || attrs.use || attrs.source || attrs.data || attrs.edit) this.announce(out);
      this.mode = name === "template" ? "html" : "head";
      if (empty) this.close(out, false);
      return;
    }
    if (!closing && name === "pre" && !this.block && /\bnx-diagram\b/.test(raw)) {
      const a = parseAttrs(raw);
      this.block = { name: "ui", attrs: {}, start, emitted: false };
      this.announce(out, (a["data-title"] ?? a.title ?? "").trim() || "Diagram");
      this.mode = "diagram";
    }
    if (!closing && (name === "script" || name === "style") && this.block) this.rawHtml = name;
    this.literal(out, raw);
  }

  private beginJson(): void {
    this.candidate = { start: this.offset, cursor: new JsonCursor(this.maxDepth), raw: "", size: 0, over: false, direct: Boolean(this.block?.emitted) };
    this.mode = "json";
  }

  /** One structural step. A non-JSON prefix such as a Markdown link replays only its undecided prefix. */
  private jsonChar(out: FlowEvent[], c: string): boolean {
    const j = this.candidate!;
    if (!j.cursor.inString && c === "<") { this.finishJson(out); return false; }
    const result = j.cursor.push(c);
    this.stats.jsonSteps++;
    // A malformed object in an untyped visual must never fall through to HTML.
    // Keep scanning to its end, so even markup inside a quoted value is inert.
    if (result === "not-json" && !(this.block && !j.direct && j.raw[0] === "{")) {
      this.candidate = undefined;
      if (this.block) this.html(out);
      else this.mode = "text";
      if (!j.direct && !j.over) this.literal(out, j.raw);
      return false;
    }
    j.size++;
    if (!j.over && (result === "depth" || j.size > this.maxJson)) {
      this.report(result === "depth" ? "depth-limit" : "size-limit", j.start, this.block ? "discard" : "preserve", this.offset + 1);
      if (this.block) this.block.discarded = true;
      else this.delta(out, "text", j.raw);
      j.raw = "";
      j.over = true;
    }
    if (j.direct) this.delta(out, "body", c);
    else if (j.over) { if (!this.block) this.delta(out, "text", c); }
    else {
      j.raw += c;
      this.stats.peakBuffered = Math.max(this.stats.peakBuffered, j.size + this.spaces.length);
    }
    if (result === "end") this.finishJson(out, this.offset + 1);
    return true;
  }

  private finishJson(out: FlowEvent[], end = this.offset): void {
    const j = this.candidate!;
    this.candidate = undefined;
    const wrapped = !!this.block;
    if (!j.direct && !j.over) {
      const spec = inferUi(j.raw, wrapped, this.maxDepth, this.options.catalog);
      if (spec.kind === "ui") {
        if (spec.repaired) this.report("repaired-json", j.start, "reconcile", end);
        this.report(wrapped ? "missing-use" : "missing-wrapper", j.start, "promote", end);
        this.block ??= { name: "ui", attrs: {}, start: j.start, emitted: false };
        this.block.attrs.use = "ui";
        this.announce(out, spec.title);
        this.delta(out, "body", this.spaces + spec.body);
        if (!wrapped) this.close(out, false);
      } else {
        // Unknown data stays inert, never passed through an HTML renderer. Do not print long broken component dumps.
        const drop = spec.kind === "malformed" && j.size >= 160 && j.raw.includes('"type"');
        const code = spec.kind === "malformed" ? "invalid-json" : spec.kind === "invalid" ? "invalid-props" :
          spec.kind === "unsafe" ? "unsafe-props" : "unknown-component";
        this.report(code, j.start, drop ? "discard" : "preserve", end);
        if (!drop) this.delta(out, "text", this.spaces + j.raw);
      }
    }
    this.spaces = "";
    this.mode = wrapped ? "tail" : "text";
    this.md.afterBlock();
  }

  feed(chunk: string): FlowEvent[] {
    const out: FlowEvent[] = [];
    for (let i = 0; i < chunk.length;) {
      const c = chunk[i]!;
      if (this.tag) {
        const tag = this.tag;
        if (tag.raw.length >= this.maxTag) {
          this.report("tag-limit", this.offset - tag.raw.length, "preserve");
          this.tag = undefined;
          this.literal(out, tag.raw);
          continue;
        }
        const step = tag.push(c);
        if (step === "mismatch") {
          this.tag = undefined;
          this.literal(out, tag.raw);
          continue;
        }
        i++; this.offset++;
        if (step === "end") { this.tag = undefined; this.handleTag(out, tag); }
        continue;
      }
      if (this.mode === "json") {
        if (!this.jsonChar(out, c)) continue;
      } else if (c === "<" && (this.block || !this.md.protected())) {
        this.tag = new TagLexer();
      } else if (this.mode === "head" || this.mode === "tail") {
        if (/\s/.test(c) && this.spaces.length < this.maxTag) this.spaces += c;
        // An extra closing bracket after a finished JSON body is a counting slip by the model: drop it, never show it as prose.
        else if (this.mode === "tail" && (c === "]" || c === "}")) this.report("repaired-json", this.offset, "reconcile", this.offset + 1);
        else if (this.mode === "tail") { this.missingCloser(out); continue; }
        else if (c === "{" || c === "[") {
          if (this.block!.emitted) { this.delta(out, "body", this.spaces); this.spaces = ""; }
          this.beginJson();
          continue;
        } else { this.html(out); continue; }
      } else if (this.block) {
        this.delta(out, "body", c);
      } else if ((c === "{" || c === "[") && this.options.recoverBare !== false && !this.md.protected() && this.md.atBoundary()) {
        this.beginJson();
        continue;
      } else {
        this.md.push(c);
        this.delta(out, "text", c);
      }
      i++; this.offset++;
    }
    this.stats.consumed = this.offset;
    return out;
  }

  flush(): FlowEvent[] {
    const out: FlowEvent[] = [];
    if (this.tag) {
      const tag = this.tag;
      this.tag = undefined;
      if (!tag.closing && (tag.name === "ui" || tag.name === "template")) this.report("incomplete-tag", this.offset - tag.raw.length, "discard");
      else this.literal(out, tag.raw);
    }
    if (this.candidate) this.finishJson(out);
    if (this.block) {
      if (this.mode === "diagram") this.delta(out, "body", "</pre>");
      if (this.mode === "tail" && !this.block.discarded) this.delta(out, this.block.emitted ? "body" : "text", this.spaces);
      this.close(out, true);
    }
    return out;
  }
}
export interface ParsedFlowSegment {
  type: "text" | "ui" | "template";
  /** Markdown for `text`, an HTML fragment / JSON for `ui`, template source for `template`. */
  content: string;
  title?: string;
  attrs?: Record<string, string>;
}

/** Non-streaming parse of a complete flow answer into ordered segments. */
export function parseFlow(raw: string, options?: FlowParserOptions): ParsedFlowSegment[] {
  const parser = new StreamingFlowParser(options);
  const events = [...parser.feed(raw), ...parser.flush()];
  const segments: ParsedFlowSegment[] = [];
  let current: ParsedFlowSegment | null = null;
  for (const ev of events) {
    if (ev.kind === "text") {
      if (current?.type === "text") current.content += ev.delta;
      else segments.push((current = { type: "text", content: ev.delta }));
    } else if (ev.kind === "open") {
      segments.push((current = { type: ev.block, content: "", title: ev.title, attrs: ev.attrs }));
    } else if (ev.kind === "body") {
      if (current && current.type !== "text") current.content += ev.delta;
    } else {
      if (ev.discarded && current) segments.pop();
      current = null;
    }
  }
  return segments.filter((s) => s.content.trim() !== "" || (s.type === "ui" && (s.attrs?.use || s.attrs?.source)));
}
export { ProgressiveUi } from "./progressive.js";
