/** Only the small protocol vocabulary needs prefix matching. Attribute text is consumed once, with quote state. */
export type TagName = "ui" | "template" | "pre" | "script" | "style";
const tags = new Map<string, TagName>([
  ["netra-ui", "ui"], ["netra_ui", "ui"], ["netraui", "ui"],
  ["netra-template", "template"], ["netra_template", "template"], ["netratemplate", "template"],
  ["pre", "pre"], ["script", "script"], ["style", "style"],
]);
const prefixes = new Set<string>();
for (const name of tags.keys()) for (let i = 1; i <= name.length; i++) prefixes.add(name.slice(0, i));

export class TagLexer {
  raw = "<";
  closing = false;
  name?: TagName;
  private word = "";
  private quote = "";
  private escaped = false;

  /** On mismatch the current character is not consumed: it may itself open another tag. */
  push(c: string): "more" | "end" | "mismatch" {
    if (!this.name) {
      if (c === "/" && this.raw.length === 1) this.closing = true;
      else if (!this.word && (c === " " || c === "\t")) { /* tolerate < netra-ui */ }
      else if (c === ">" || c === "/" || /\s/.test(c)) {
        this.name = tags.get(this.word);
        if (!this.name) return "mismatch";
      } else {
        const next = this.word + c.toLowerCase();
        if (!prefixes.has(next)) return "mismatch";
        this.word = next;
      }
    }
    if (this.closing && this.name && !/[\s>]/.test(c)) return "mismatch";
    if (this.quote) {
      if (this.escaped) this.escaped = false;
      else if (c === "\\") this.escaped = true;
      else if (c === this.quote) this.quote = "";
    } else if (c === '"' || c === "'") this.quote = c;
    else if (c === "<") return "mismatch";
    else if (c === ">") { this.raw += c; return "end"; }
    this.raw += c;
    return "more";
  }
}

export function parseAttrs(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  let i = 0;
  const space = () => { while (i < tag.length && /\s/.test(tag[i]!)) i++; };
  while (i < tag.length) {
    if (!/[a-z_:]/i.test(tag[i]!)) { i++; continue; }
    const key = i++;
    while (i < tag.length && /[\w:.-]/.test(tag[i]!)) i++;
    const name = tag.slice(key, i).toLowerCase();
    space();
    if (tag[i] !== "=") continue;
    i++;
    space();
    const q = tag[i] === '"' || tag[i] === "'" ? tag[i++] : undefined;
    const start = i;
    if (q) {
      while (i < tag.length && tag[i] !== q) i += tag[i] === "\\" ? 2 : 1;
      if (i >= tag.length) break;
    } else {
      while (i < tag.length && !/[\s"'>/]/.test(tag[i]!)) i++;
    }
    if (name !== "__proto__" && name !== "constructor" && name !== "prototype") attrs[name] = tag.slice(start, i);
    if (q) i++;
  }
  return attrs;
}

/** Constant-space Markdown context: no retained history, including on very long lines. */
export class MarkdownContext {
  private fence = "";
  private width = 0;
  private inline = 0;
  private marker = "";
  private run = 0;
  private indent = 0;
  private punctuation = false;
  private separated = false;
  private escaped = false;
  private closing = false;

  private finishMarkers(): void {
    if (!this.run) return;
    if (this.indent <= 3 && this.run >= 3) {
      if (!this.fence) {
        this.fence = this.marker;
        this.width = this.run;
        this.inline = 0;
      } else if (this.marker === this.fence && this.run >= this.width) this.closing = true;
    } else if (!this.fence && this.marker === "\x60") {
      if (!this.inline) this.inline = this.run;
      else if (this.inline === this.run) this.inline = 0;
    }
    this.indent = 4;
    this.punctuation = this.separated = false;
    this.run = 0;
  }
  protected(): boolean {
    this.finishMarkers();
    return Boolean(this.fence || this.inline || this.escaped);
  }
  atBoundary(): boolean {
    return this.indent <= 3 || this.separated;
  }
  afterBlock(): void {
    this.indent = 0;
    this.punctuation = this.separated = this.escaped = false;
  }
  push(c: string): void {
    if (!this.escaped && (c === "\x60" || c === "~")) {
      if (c !== this.marker) this.finishMarkers();
      this.marker = c;
      this.run++;
      return;
    }
    this.finishMarkers();
    if (c === "\n" || c === "\r") {
      if (this.closing) this.fence = "";
      this.closing = false;
      this.inline = 0;
      this.afterBlock();
    } else if (c === " " || c === "\t") {
      this.indent = Math.min(4, this.indent + (c === "\t" ? 4 : 1));
      this.separated = this.punctuation;
      this.escaped = false;
    } else {
      this.closing = false;
      this.indent = 4;
      this.punctuation = ".:!?)]".includes(c);
      this.separated = false;
      this.escaped = !this.fence && !this.escaped && c === "\\";
    }
  }
}
