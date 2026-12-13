/**
 * Syntax colour for Code blocks, server-side, with no dependencies: one scanner, a small table of language families. Output is escaped
 * HTML with `nxk-tk-*` spans (keyword, string, number, comment, function, type, property, tag, attribute, variable, operator), coloured
 * by the kit's CSS in light and dark. Unknown languages are guessed from the code; anything unrecognised is still escaped plain text.
 */

type Family = { kw: Set<string>; lit: Set<string>; line: string[]; block?: [string, string]; types?: boolean; tags?: boolean; vars?: boolean; flags?: boolean; keys?: boolean };

const words = (s: string) => new Set(s.split(/\s+/).filter(Boolean));
const C_LIT = words("true false null undefined NaN Infinity this self super nil None True False");
const FAMILIES: Record<string, Family> = {
  js: { kw: words("const let var function return if else for while do switch case break continue new delete typeof instanceof in of class extends import export from default async await yield try catch finally throw static get set interface type enum implements public private protected readonly declare namespace as satisfies keyof"), lit: C_LIT, line: ["//"], block: ["/*", "*/"], types: true },
  py: { kw: words("def return if elif else for while in not and or is import from as class with try except finally raise lambda yield pass break continue global nonlocal async await assert del match case print"), lit: C_LIT, line: ["#"], types: true },
  go: { kw: words("func return if else for range switch case break continue go defer chan select struct interface map package import var const type fallthrough default"), lit: C_LIT, line: ["//"], block: ["/*", "*/"], types: true },
  rust: { kw: words("fn let mut return if else for while loop match in impl trait struct enum use mod pub crate self super as where async await move ref const static unsafe dyn type"), lit: C_LIT, line: ["//"], block: ["/*", "*/"], types: true },
  c: { kw: words("int long short char float double void bool auto const static extern struct union enum typedef return if else for while do switch case break continue goto sizeof class public private protected virtual override new delete template typename namespace using try catch throw final abstract interface extends implements package import synchronized volatile string var"), lit: C_LIT, line: ["//"], block: ["/*", "*/"], types: true },
  sql: { kw: words("select from where and or not insert into values update set delete create table index view drop alter add join left right inner outer full on group by order having limit offset as distinct union all case when then else end primary key foreign references null is in like between exists with returning count sum avg min max asc desc"), lit: C_LIT, line: ["--"], block: ["/*", "*/"] },
  sh: { kw: words("if then else elif fi for in do done while case esac function return export local echo cd sudo npm npx pnpm yarn bun git curl wget node python pip uv brew docker kubectl make cat ls rm mkdir cp mv"), lit: C_LIT, line: ["#"], vars: true, flags: true },
  json: { kw: words(""), lit: words("true false null"), line: [], keys: true },
  yaml: { kw: words(""), lit: words("true false null yes no on off"), line: ["#"], keys: true },
  css: { kw: words("important media supports keyframes from to and not only screen"), lit: words(""), line: [], block: ["/*", "*/"], keys: true },
  html: { kw: words(""), lit: words(""), line: [], block: ["<!--", "-->"], tags: true },
};
const ALIAS: Record<string, string> = {
  javascript: "js", jsx: "js", ts: "js", typescript: "js", tsx: "js", mjs: "js", cjs: "js", node: "js",
  python: "py", py3: "py", golang: "go", rs: "rust", java: "c", kotlin: "c", swift: "c", cpp: "c", "c++": "c", cs: "c", csharp: "c", "c#": "c", php: "c", dart: "c", scala: "c",
  bash: "sh", shell: "sh", zsh: "sh", console: "sh", terminal: "sh", powershell: "sh", ps: "sh",
  postgres: "sql", postgresql: "sql", mysql: "sql", sqlite: "sql", yml: "yaml", toml: "yaml", ini: "yaml", scss: "css", less: "css",
  xml: "html", svg: "html", vue: "html", svelte: "html", jsonc: "json",
};

/** The language family for a label, or a guess from the code itself. */
export function codeFamily(lang: string, code: string): string {
  const l = lang.trim().toLowerCase();
  if (FAMILIES[l]) return l;
  if (ALIAS[l]) return ALIAS[l]!;
  const t = code.trim();
  if (/^[[{]/.test(t)) { try { JSON.parse(t); return "json"; } catch { /* not json */ } }
  if (/^<(!doctype|[a-z][\w-]*)[\s>]/i.test(t)) return "html";
  if (/^\s*(select|insert|update|create|with)\s/i.test(t)) return "sql";
  if (/^(\$ |npm |npx |pnpm |yarn |curl |git |cd |brew |pip |docker )/m.test(t)) return "sh";
  if (/^\s*(def |from \w+ import|import \w+$|class \w+(\(.*\))?:)/m.test(t)) return "py";
  if (/^\s*(func |package \w+)/m.test(t)) return "go";
  if (/^\s*(fn |use \w+::|let mut )/m.test(t)) return "rust";
  if (/^[\w.#:-][^{]*\{[^}]*:[^}]*;/.test(t) && !/function|=>/.test(t)) return "css";
  return lang ? "plain" : "js";
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const span = (cls: string, text: string) => `<span class="nxk-tk-${cls}">${esc(text)}</span>`;

/** Highlight code as escaped HTML. Bounded: very long inputs are returned plain. */
export function highlightCode(code: string, lang = ""): string {
  const fam = codeFamily(lang, code);
  const f = FAMILIES[fam];
  if (!f || code.length > 40_000) return esc(code);
  if (f.tags) return highlightMarkup(code);
  let out = "", i = 0;
  const n = code.length;
  const at = (s: string) => code.startsWith(s, i);
  while (i < n) {
    const ch = code[i]!;
    // comments
    const line = f.line.find(at);
    if (line && !(fam === "sh" && line === "#" && i > 0 && /[\w$]/.test(code[i - 1]!))) { const e = code.indexOf("\n", i); const j = e < 0 ? n : e; out += span("com", code.slice(i, j)); i = j; continue; }
    if (f.block && at(f.block[0])) { const e = code.indexOf(f.block[1], i + f.block[0].length); const j = e < 0 ? n : e + f.block[1].length; out += span("com", code.slice(i, j)); i = j; continue; }
    // strings (python triple quotes, template literals, escapes); a JSON/YAML/CSS key is a property
    if (ch === '"' || ch === "'" || ch === "`") {
      const triple = fam === "py" && code.startsWith(ch.repeat(3), i) ? ch.repeat(3) : "";
      let j = i + (triple ? 3 : 1);
      while (j < n) { if (code[j] === "\\") { j += 2; continue; } if (triple ? code.startsWith(triple, j) : code[j] === ch) { j += triple ? 3 : 1; break; } if (!triple && ch !== "`" && code[j] === "\n") break; j++; }
      const str = code.slice(i, j);
      out += span(f.keys && /^\s*:/.test(code.slice(j, j + 8)) ? "prop" : "str", str); i = j; continue;
    }
    // numbers
    const num = /^(0x[\da-f]+|\d[\d_]*(\.\d+)?(e[+-]?\d+)?[a-z%]*|\.\d+)/i.exec(code.slice(i, i + 40));
    if (num && !/[\w$]/.test(code[i - 1] ?? "")) { out += span("num", num[0]); i += num[0].length; continue; }
    // shell variables and flags
    if (f.vars && ch === "$") { const m = /^\$(\{[^}]{0,60}\}|[\w@#?*!-]+)/.exec(code.slice(i, i + 64)); if (m) { out += span("var", m[0]); i += m[0].length; continue; } }
    if (f.flags && ch === "-" && /\s/.test(code[i - 1] ?? " ")) { const m = /^--?[\w][\w-]*/.exec(code.slice(i, i + 48)); if (m) { out += span("attr", m[0]); i += m[0].length; continue; } }
    // identifiers: keywords, literals, calls, types, keys
    const id = /^[A-Za-z_$@][\w$-]*/.exec(code.slice(i, i + 80));
    if (id) {
      let w = id[0];
      if (fam !== "css" && fam !== "yaml" && fam !== "sh") w = /^[A-Za-z_$@][\w$]*/.exec(w)![0];
      const after = code.slice(i + w.length, i + w.length + 4);
      const lower = fam === "sql" ? w.toLowerCase() : w;
      const cls = f.lit.has(w) ? "lit"
        : f.kw.has(lower) || (fam === "css" && w.startsWith("@")) ? "kw"
        : f.keys && /^\s*:/.test(after) && fam !== "css" ? "prop"
        : fam === "css" && /^\s*:/.test(after) && /[{;]$|^$/.test(prevChar(code, i)) ? "prop"
        : /^\s*\(/.test(after) ? "fn"
        : w.startsWith("@") ? "attr"
        : f.types && /^[A-Z][a-z]/.test(w) ? "type"
        : "";
      out += cls ? span(cls, w) : esc(w); i += w.length; continue;
    }
    // operators: one span per run
    const op = /^(=>|===|!==|==|!=|<=|>=|&&|\|\||\?\?|::|->|[=+\-*/%<>!&|^~?:])/.exec(code.slice(i, i + 3));
    if (op) { out += span("op", op[0]); i += op[0].length; continue; }
    out += esc(ch); i++;
  }
  return out;
}

/** The previous non-space character before i (a short backward scan). */
function prevChar(code: string, i: number): string {
  for (let j = i - 1; j >= 0 && j >= i - 200; j--) if (!/\s/.test(code[j]!)) return code[j]!;
  return "";
}

/** HTML / XML / SVG: tags, attribute names, attribute values, comments. */
function highlightMarkup(code: string): string {
  let out = "", i = 0;
  const n = code.length;
  while (i < n) {
    if (code.startsWith("<!--", i)) { const e = code.indexOf("-->", i + 4); const j = e < 0 ? n : e + 3; out += span("com", code.slice(i, j)); i = j; continue; }
    if (code[i] === "<" && /[!/a-zA-Z]/.test(code[i + 1] ?? "")) {
      const m = /^<\/?[!\w:-]+/.exec(code.slice(i, i + 64))!;
      out += span("tag", m[0]); i += m[0].length;
      while (i < n && code[i] !== ">") {
        const a = /^\s+|^[\w:@.-]+|^=|^"[^"]*"|^'[^']*'|^\/|^[^>]/.exec(code.slice(i, i + 4000))!;
        const t = a[0];
        out += /^["']/.test(t) ? span("str", t) : /^[\w:@.-]+$/.test(t) ? span("attr", t) : t === "=" ? span("op", t) : esc(t);
        i += t.length;
      }
      if (code[i] === ">") { out += span("tag", ">"); i++; }
      continue;
    }
    const e = code.indexOf("<", i + 1);
    const j = e < 0 ? n : e;
    out += esc(code.slice(i, j)); i = j;
  }
  return out;
}
