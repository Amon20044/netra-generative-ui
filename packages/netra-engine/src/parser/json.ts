/**
 * Tracks a single JSON value. No chunk concatenation or scans from the beginning.
 * A stack records the expected closers. The counts make stray closers O(1), even
 * in deeply nested input. Once over budget we drain the value with just a depth counter.
 */
export class JsonCursor {
  readonly stack: string[] = [];
  private objects = 0;
  private arrays = 0;
  private escape = false;
  private firstKey = true;
  private overflow = 0;
  inString = false;
  mismatched = false;
  constructor(readonly maxDepth: number) {}

  push(c: string): "more" | "end" | "not-json" | "depth" {
    if (this.inString) {
      if (this.escape) this.escape = false;
      else if (c === "\\") this.escape = true;
      else if (c === '"') this.inString = false;
      return "more";
    }
    if (this.firstKey && this.stack.length === 1 && !/\s/.test(c)) {
      this.firstKey = false;
      if (this.objects ? c !== '"' && c !== "}" : !'["{]-0123456789tfn'.includes(c)) return "not-json";
    }
    if (c === '"') this.inString = true;
    else if (c === "{" || c === "[") {
      if (this.stack.length === this.maxDepth) {
        this.overflow++;
        return this.overflow === 1 ? "depth" : "more";
      }
      if (c === "{") { this.objects++; this.stack.push("}"); }
      else { this.arrays++; this.stack.push("]"); }
    } else if (c === "}" || c === "]") {
      if (this.overflow) { this.overflow--; return "more"; }
      if (this.stack.at(-1) !== c) this.mismatched = true;
      if (!(c === "}" ? this.objects : this.arrays)) return "more";
      let closer;
      do {
        closer = this.stack.pop();
        if (closer === "}") this.objects--;
        else this.arrays--;
      } while (closer !== c);
      if (!this.stack.length) return "end";
    }
    return "more";
  }
}

/** One bounded recovery pass, only for malformed input. Never edits the inside of a quoted token. */
export function closeJsonStructure(text: string, maxDepth = 128): string | undefined {
  const start = text.search(/[[{]/);
  if (start < 0) return undefined;
  const stack: string[] = [];
  const counts: Record<string, number> = { "}": 0, "]": 0 };
  let quoted = false, escaped = false;
  // Keep slices between repairs so a long sequence of missing brackets never
  // recopies the growing prefix. Indices refer to input offsets.
  const parts: string[] = [];
  let copied = start;
  function edit(at: number, insert: string, skip = 0) {
    parts.push(text.slice(copied, at), insert);
    copied = at + skip;
  }
  let comma = -1, key = -1;
  const pop = () => {
    const c = stack.pop()!;
    counts[c] = counts[c]! - 1;
    return c;
  };
  for (let i = start; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') quoted = false;
      if (c === "\n" || c === "\r") {
        // Preserve a pending list/key repair before editing this quoted token.
        if (key >= copied) key = -1;
        edit(i, c === "\n" ? "\\n" : "\\r", 1);
      }
      continue;
    }
    if (c === '"') { quoted = true; key = comma; }
    else if (c === ":" && key >= 0 && stack.at(-1) === "]" && counts["}"]) {
      // A new key inside a list is evidence of a missing ']' before its comma.
      let missing = "";
      while (stack.at(-1) === "]") missing += pop();
      edit(key, missing);
      key = -1;
    } else if (c === "{" || c === "[") {
      if (stack.length >= maxDepth) return undefined;
      const end = c === "{" ? "}" : "]";
      counts[end] = counts[end]! + 1;
      stack.push(end);
    } else if (c === "}" || c === "]") {
      if (!counts[c]) { edit(i, "", 1); comma = key = -1; continue; }
      if (comma >= copied) edit(comma, "", 1);
      while (stack.at(-1) !== c) edit(i, pop());
      pop();
      if (!stack.length) {
        parts.push(text.slice(copied, i + 1));
        return parts.join("");
      }
      comma = key = -1;
      continue;
    }
    if (c === ",") comma = i;
    else if (!/\s/.test(c)) comma = -1;
  }
  if (comma >= copied) edit(comma, "", 1);
  parts.push(text.slice(copied));
  if (quoted) parts.push(escaped ? '\\"' : '"');
  parts.push(stack.reverse().join(""));
  return parts.join("");
}
