/** Heading ids, shared by the renderer, the outline and search so their links always agree. */
export const slugify = (text: string) => text.toLowerCase().replace(/[`*_]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "section";

export interface Heading { depth: 2 | 3; text: string; id: string }

/** The `##` and `###` headings of a Markdown page, ignoring fenced code. */
export function headingsOf(markdown: string): Heading[] {
  const out: Heading[] = [];
  let fenced = false;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    const match = !fenced && /^(##|###) (.+)$/.exec(line);
    if (!match) continue;
    const text = match[2]!.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/`/g, "").trim();
    out.push({ depth: match[1]!.length as 2 | 3, text, id: slugify(text) });
  }
  return out;
}
