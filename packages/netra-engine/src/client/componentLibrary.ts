/**
 * The component library: components the model designed (`<netra-template>`) are kept on this device and offered back to the model in later
 * answers and later sessions, so a design is made once and reused (fewer tokens, the same look every time). Two-way: the model defines,
 * the client keeps; the client sends back only what is relevant, the model renders it with `use="id"`.
 *
 * Retrieval never scans every component: an inverted index maps words (from the id, the title it was first shown under, the question
 * that produced it and the text inside it) to component ids, so a question touches only the components that share a word with it.
 */
export interface CachedComponent {
  id: string;
  source: string;
  /** Words that describe it (the semantic index). */
  tags: string[];
  /** Where it was first used ("Monthly spending"). */
  title?: string;
  uses: number;
  lastUsed: number;
  createdAt: number;
}

export interface ComponentLibraryOptions {
  /** localStorage key. Default "netra.components.v1". */
  storageKey?: string;
  /** Components kept (least recently used are dropped). Default 60. */
  max?: number;
  /** Largest component kept (characters). Default 12000. */
  maxSource?: number;
  /** A storage with getItem/setItem (default: localStorage when available, else memory only). */
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  now?: () => number;
}

const STOP = new Set("the a an and or of to in on for with by is are was be this that it as at from how what why when which your you my our me show make build give explain about into over under than then".split(" "));
const words = (text: string): string[] =>
  text.toLowerCase().replace(/<[^>]*>/g, " ").replace(/\{\{[^}]*\}\}/g, " ").split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));

/** The words that describe a component, most telling first (id and title words, then the question, then its own text by frequency). */
function describe(id: string, source: string, title?: string, query?: string): string[] {
  const counts = new Map<string, number>();
  for (const w of words(source)) counts.set(w, (counts.get(w) ?? 0) + 1);
  const body = [...counts.entries()].filter(([w]) => !/^(nx|div|span|class|style|data|var|px|rem|none|auto)$/.test(w)).sort((a, b) => b[1] - a[1]).map(([w]) => w);
  return [...new Set([...words(id.replace(/-/g, " ")), ...words(title ?? ""), ...words(query ?? ""), ...body])].slice(0, 40);
}

export class ComponentLibrary {
  private readonly items = new Map<string, CachedComponent>();
  private readonly index = new Map<string, Set<string>>();
  private readonly key: string;
  private readonly max: number;
  private readonly maxSource: number;
  private readonly storage: Pick<Storage, "getItem" | "setItem"> | null;
  private readonly now: () => number;

  constructor(options: ComponentLibraryOptions = {}) {
    this.key = options.storageKey ?? "netra.components.v1";
    this.max = options.max ?? 60;
    this.maxSource = options.maxSource ?? 12_000;
    this.now = options.now ?? Date.now;
    this.storage = options.storage !== undefined ? options.storage : typeof localStorage !== "undefined" ? localStorage : null;
    this.load();
  }

  private load(): void {
    try {
      const raw = this.storage?.getItem(this.key);
      const list = raw ? (JSON.parse(raw) as CachedComponent[]) : [];
      for (const c of Array.isArray(list) ? list : []) if (c && typeof c.id === "string" && typeof c.source === "string" && Array.isArray(c.tags)) this.put(c);
    } catch { /* a broken store starts empty */ }
  }

  private save(): void {
    try { this.storage?.setItem(this.key, JSON.stringify([...this.items.values()])); } catch { /* storage full or private mode: memory only */ }
  }

  private put(c: CachedComponent): void {
    this.unindex(c.id);
    this.items.set(c.id, c);
    for (const t of c.tags) { let s = this.index.get(t); if (!s) this.index.set(t, (s = new Set())); s.add(c.id); }
  }

  private unindex(id: string): void {
    const old = this.items.get(id);
    if (!old) return;
    for (const t of old.tags) { const s = this.index.get(t); s?.delete(id); if (s && !s.size) this.index.delete(t); }
    this.items.delete(id);
  }

  /** Keep a component the model just designed. Ignores ids that are not kebab-case and sources that are too large. */
  add(id: string, source: string, context: { title?: string; query?: string } = {}): void {
    if (!/^[a-z][a-z0-9-]{1,47}$/.test(id) || !source.trim() || source.length > this.maxSource) return;
    const t = this.now();
    const before = this.items.get(id);
    this.put({ id, source, tags: describe(id, source, context.title ?? before?.title, context.query), title: context.title ?? before?.title, uses: (before?.uses ?? 0) + 1, lastUsed: t, createdAt: before?.createdAt ?? t });
    while (this.items.size > this.max) {
      const oldest = [...this.items.values()].sort((a, b) => a.lastUsed - b.lastUsed)[0];
      if (!oldest) break;
      this.unindex(oldest.id);
    }
    this.save();
  }

  /** A component was rendered again: it moves up. */
  touch(id: string, title?: string): void {
    const c = this.items.get(id);
    if (!c) return;
    this.put({ ...c, uses: c.uses + 1, lastUsed: this.now(), title: c.title ?? title });
    this.save();
  }

  has(id: string): boolean { return this.items.has(id); }
  get size(): number { return this.items.size; }
  list(): CachedComponent[] { return [...this.items.values()].sort((a, b) => b.lastUsed - a.lastUsed); }

  remove(id: string): void { this.unindex(id); this.save(); }
  clear(): void { for (const id of [...this.items.keys()]) this.unindex(id); this.save(); }

  /**
   * The components worth offering for this question, as `{ id: source }` (ready for the request's `templates`). Only components that share
   * a word with the question are scored (index lookup, no scan); ties go to the most used and most recent. Bounded by count and size.
   */
  relevant(query: string, options: { limit?: number; maxChars?: number; exclude?: string[] } = {}): Record<string, string> {
    const limit = options.limit ?? 5;
    const budget = options.maxChars ?? 24_000;
    const score = new Map<string, number>();
    for (const w of new Set(words(query))) for (const id of this.index.get(w) ?? []) score.set(id, (score.get(id) ?? 0) + 1);
    const t = this.now();
    const ranked = [...score.entries()]
      .filter(([id]) => !options.exclude?.includes(id))
      .map(([id, s]) => { const c = this.items.get(id)!; return { c, s: s + Math.log1p(c.uses) * 0.3 - Math.min(1, (t - c.lastUsed) / (30 * 86_400_000)) * 0.3 }; })
      .sort((a, b) => b.s - a.s);
    const out: Record<string, string> = {};
    let size = 0;
    for (const { c } of ranked) {
      if (Object.keys(out).length >= limit || size + c.source.length > budget) break;
      out[c.id] = c.source;
      size += c.source.length;
    }
    return out;
  }
}
