/**
 * Incremental readers for streaming 3D input. The model writes `{"title":"...","parts":[{...},{...}],"ops":[{...}],"steps":[...]}` (or, for an edit,
 * a JSON array of patches) token by token; these yield each object the moment it closes, so the viewer can show the model being built part by part
 * (parent first), then the operations applied one at a time, instead of waiting for the whole block.
 *
 * They are tolerant scanners, not JSON parsers: strings and escapes are respected, a half-written object is never emitted, trailing garbage is
 * ignored, and nothing here ever throws.
 */
export interface StreamedScene {
  /** Header fields found before the parts array (title, view, height, labels, look, floor, autoRotate). */
  meta?: Record<string, unknown>;
  /** Newly completed part objects, in order. */
  parts: Array<Record<string, unknown>>;
  /** Newly completed op objects (radial, mirror, subtract, smooth-union...), in order. */
  ops: Array<Record<string, unknown>>;
}

const META_STRING = /"(title|view|labels|look|space)"\s*:\s*"((?:[^"\\]|\\.)*)"/g;
const META_NUMBER = /"(height)"\s*:\s*(-?\d+(?:\.\d+)?)/;
const META_BOOL = /"(floor|autoRotate|always)"\s*:\s*(true|false)/g;

/** Walks an array of objects inside a growing text and returns each object when it closes. */
class ArrayScanner {
  private scanned = 0;
  private depth = 0;
  private inString = false;
  private escaped = false;
  private objStart = -1;
  done = false;
  constructor(private start: number) {
    this.scanned = start;
  }

  scan(t: string): Array<Record<string, unknown>> {
    const out: Array<Record<string, unknown>> = [];
    for (let i = this.scanned; i < t.length && !this.done; i++) {
      const ch = t[i]!;
      if (this.inString) {
        if (this.escaped) this.escaped = false;
        else if (ch === "\\") this.escaped = true;
        else if (ch === '"') this.inString = false;
        continue;
      }
      if (ch === '"') { this.inString = true; continue; }
      if (ch === "{") { if (this.depth === 0) this.objStart = i; this.depth++; continue; }
      if (ch === "}") {
        this.depth = Math.max(0, this.depth - 1);
        if (this.depth === 0 && this.objStart >= 0) {
          const raw = t.slice(this.objStart, i + 1);
          this.objStart = -1;
          try {
            const obj = JSON.parse(raw.replace(/,\s*([}\]])/g, "$1")) as unknown;
            if (obj && typeof obj === "object" && !Array.isArray(obj)) out.push(obj as Record<string, unknown>);
          } catch { /* a malformed object is skipped; the final render repairs the whole scene */ }
        }
        continue;
      }
      if (ch === "]" && this.depth === 0) { this.done = true; this.scanned = i + 1; return out; }
    }
    if (!this.done) this.scanned = t.length;
    return out;
  }
  get end(): number { return this.scanned; }
}

export class StreamingSceneParser {
  private text = "";
  private parts: ArrayScanner | null = null;
  private ops: ArrayScanner | null = null;
  private metaSent = false;
  /** Number of parts emitted so far. */
  count = 0;

  /** True once the `"parts": [` array has been seen: the scene is built from parts (not a catalogue asset) and can be shown live. */
  get hasParts(): boolean {
    return this.parts !== null;
  }

  push(delta: string): StreamedScene {
    const out: StreamedScene = { parts: [], ops: [] };
    if (!delta) return out;
    this.text += delta;
    try {
      if (!this.parts) {
        const m = /"parts"\s*:\s*\[/.exec(this.text);
        if (!m) return out;
        this.parts = new ArrayScanner(m.index + m[0].length);
        if (!this.metaSent) {
          this.metaSent = true;
          const head = this.text.slice(0, m.index);
          const meta: Record<string, unknown> = {};
          for (const hit of head.matchAll(META_STRING)) { try { meta[hit[1]!] = JSON.parse(`"${hit[2]}"`); } catch { /* skip */ } }
          const n = META_NUMBER.exec(head); if (n) meta[n[1]!] = Number(n[2]);
          for (const hit of head.matchAll(META_BOOL)) meta[hit[1]!] = hit[2] === "true";
          if (Object.keys(meta).length) out.meta = meta;
        }
      }
      if (!this.parts.done) {
        const got = this.parts.scan(this.text);
        out.parts.push(...got);
        this.count += got.length;
      }
      if (this.parts.done) {
        if (!this.ops) {
          const m = /"ops"\s*:\s*\[/.exec(this.text.slice(this.parts.end));
          if (m) this.ops = new ArrayScanner(this.parts.end + m.index + m[0].length);
        }
        if (this.ops && !this.ops.done) out.ops.push(...this.ops.scan(this.text));
      }
    } catch {
      /* never throw into the stream */
    }
    return out;
  }
}

/** The same, for a top-level array of patch objects (an edit block). */
export class StreamingPatchParser {
  private text = "";
  private scanner: ArrayScanner | null = null;
  push(delta: string): Array<Record<string, unknown>> {
    if (!delta) return [];
    this.text += delta;
    try {
      if (!this.scanner) {
        const m = /\[/.exec(this.text);
        if (!m) return [];
        this.scanner = new ArrayScanner(m.index + 1);
      }
      return this.scanner.done ? [] : this.scanner.scan(this.text);
    } catch {
      return [];
    }
  }
}
