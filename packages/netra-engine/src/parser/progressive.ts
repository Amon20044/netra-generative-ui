import { JsonCursor } from "./json.js";
import { inferUi } from "./inference.js";
import { fits, UI_SIGNATURE_SET } from "../uikit/signature.js";

type Props = Record<string, unknown>;
const SCALAR = new Set(["string", "number", "scalar", "boolean"]);
/**
 * A container whose finished children can be shown before it closes: its signature takes children and every argument is
 * a scalar, so any list written inside it is children, never data (a Lab's controls are data, so a Lab waits for commit).
 * Taken from the catalogue, so a container added there previews with no change here.
 */
const isContainer = (type: unknown): boolean => {
  const sig = typeof type === "string" ? UI_SIGNATURE_SET.get(type) : undefined;
  return !!sig?.children && sig.args.every((a) => SCALAR.has(a.type ?? "any"));
};
// The Dashboard layout (object form) previews its own lists too. Layouts have no signatures, so these stay named here.
const LAYOUT_GROUPS = new Set(["Dashboard"]);
const isGroup = (type: unknown) => isContainer(type) || LAYOUT_GROUPS.has(String(type));
const slots = new Set(["children","items","kpis","charts","insights"]);
const meta = new Set(["type","title","cols","gap","align","ratio","description","id","summary"]);
/**
 * Preview complete, inert children of an explicit UI block. A token is scanned
 * once and only direct child slices are decoded. No synthetic closing braces.
 * The ordinary renderer remains authoritative at commit.
 */
export class ProgressiveUi {
  private cursor = new JsonCursor(64);
  private root = "";
  private token = "";
  private key = "";
  private value = false;
  private slot = "";
  private tupleList = false;
  private childDepth = 0;
  /** Depth of the container being previewed: 0 for the root, 1 when a root list's first item is the container. */
  private base = 0;
  private index = 0;
  private header: Props = {};
  private lists = new Map<string, unknown[]>();
  private stopped = false;
  readonly stats = { scanned: 0, accepted: 0, skipped: 0, limited: false };
  private pending = false;

  get changed() { return this.pending; }

  /** Consume deltas, not the accumulated model response. */
  push(chunk: string) {
    if (this.stopped) return;
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i]!;
      if (++this.stats.scanned > 1_048_576) { this.stats.limited = true; this.stopped = true; break; }
      if (!this.root) {
        if (/\s/.test(c)) continue;
        if (c !== "[" && c !== "{") { this.stopped = true; break; }
        this.root = c;
        this.cursor.push(c);
        continue;
      }
      const before = this.cursor.stack.length;
      const quoted = this.cursor.inString;
      const result = this.cursor.push(c);
      if (result === "depth" || this.cursor.mismatched || result === "not-json") {
        this.stopped = true;
        this.stats.limited = result === "depth";
        break;
      }
      // A wrapper read as its container (see below) has closed: whatever follows it waits for commit.
      if (this.base && this.cursor.stack.length <= this.base) { this.stopped = true; break; }
      const top = this.base + 1; // depth of the previewed container's own arguments
      if (this.childDepth) {
        // A root list whose first item is a container ([["Stack", ...]]) is read as that container, one level down.
        if (!this.base && this.tupleList && !this.index && !this.stats.accepted && this.childDepth === 2 && before === 2 && c === ",") {
          const name = decode(this.token.slice(1).trim());
          if (isContainer(name)) {
            Object.assign(this, { base: 1, header: { type: name }, index: 1, tupleList: false, childDepth: 0, token: "" });
            continue;
          }
        }
        // A list of components written as one argument (["Stack", null, [[...], [...]]]): each item is a child, shown as it closes.
        if (this.childDepth === top + 1 && this.root === "[" && (c === "[" || c === "{") && !this.token.slice(1).trim()) {
          this.slot = "children";
          this.childDepth = top + 2;
          this.token = c;
          continue;
        }
        this.token += c;
        if (this.cursor.stack.length < this.childDepth) {
          this.accept(this.token);
          this.childDepth = 0;
          this.token = "";
        }
        continue;
      }
      if (result === "end") { this.stopped = true; break; }
      if (quoted) { if (before === top) this.token += c; continue; }
      const open = c === "[" || c === "{";
      if (before === top + 1 && this.slot) {
        if (open) { this.token = c; this.childDepth = top + 2; }
        else if (c === "]") this.slot = "";
        continue;
      }
      if (before !== top) continue;
      if (c === ":" && this.root === "{" && !this.value) {
        const k = decode(this.token);
        this.key = typeof k === "string" ? k : "";
        this.token = "";
        this.value = true;
      } else if (c === ",") {
        const val = decode(this.token);
        if (this.root === "[" && !this.index && typeof val === "string") this.header.type = val;
        // a container's own arguments, by position, named by its signature (a Grid's cols, a Card's title)
        const spec = this.root === "[" && this.index > 0 ? UI_SIGNATURE_SET.get(String(this.header.type))?.args[this.index - 1] : undefined;
        if (spec && val != null && fits(val, spec.type)) {
          this.header[spec.name] = val;
          if (this.stats.accepted) this.pending = true;
        }
        if (this.root === "{" && meta.has(this.key) && ["number","string"].includes(typeof val)) {
          this.header[this.key] = val;
          if (this.stats.accepted) this.pending = true;
        }
        this.token = ""; this.index++; this.key = ""; this.value = false;
      } else if (open) {
        this.token = "";
        if (this.root === "{" && c === "[" && slots.has(this.key)) this.slot = this.key;
        else if (this.root === "[" && (this.index === 0 || this.tupleList || isGroup(this.header.type))) {
          if (!this.index) { this.tupleList = true; this.header.type = "Stack"; }
          this.childDepth = top + 1;
          this.token = c;
        }
      } else this.token += c;
    }
  }

  private accept(raw: string) {
    if (this.stats.accepted >= 400) { this.stats.limited = true; return; }
    const name = this.slot || "children";
    const value = decode(raw);
    const candidate = name === "kpis"
      ? Array.isArray(value) ? ["Stat", ...value] : {type:"Stat", ...value as Props}
      : name === "charts" ? {type:"Chart", ...value as Props} : value;
    if (value === undefined || inferUi(name === "kpis" || name === "charts" ? JSON.stringify(candidate) : raw, true, 64).kind !== "ui") { this.stats.skipped++; return; }
    const list = this.lists.get(name) ?? [];
    list.push(value);
    this.lists.set(name, list);
    this.stats.accepted++;
    this.pending = true;
  }

  /** Pull at a frame boundary. Published arrays never change after delivery. */
  take(): Props | undefined {
    if (!this.pending || !isGroup(this.header.type)) return;
    const tree: Props = { ...this.header };
    this.pending = false;
    for (const [name, list] of this.lists) {
      if (name === "children" || name === "items") tree.children = list.slice();
      else if (tree.type === "Dashboard") tree[name] = list.slice();
    }
    if (tree.type === "Dashboard" && tree.children) tree.type = "Stack";
    return tree.children || tree.kpis || tree.charts || tree.insights ? tree : undefined;
  }
}
function decode(text: string): unknown {
  try { return JSON.parse(text); } catch { return undefined; }
}
