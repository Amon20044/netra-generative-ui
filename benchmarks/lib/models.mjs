// The only model ids the benchmark may call are the OpenCode Go ids listed in app/lib/models.ts (GO_MODELS).
// They are read from that file, not copied, so the list cannot drift from the app.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const MODELS_TS = join(dirname(fileURLToPath(import.meta.url)), "../../app-demo/app/lib/models.ts");

/** [{id, label, vision, thinks}] for the GO_MODELS block only (FREE_MODELS and Zen are excluded). */
export function loadGoModels(file = MODELS_TS) {
  const src = readFileSync(file, "utf8");
  const start = src.indexOf("export const GO_MODELS");
  const end = src.indexOf("];", start);
  if (start < 0 || end < 0) throw new Error("GO_MODELS block not found in app/lib/models.ts");
  const block = src.slice(start, end);
  const out = [];
  for (const line of block.split("\n")) {
    const m = /^\s*go\('([^']+)',\s*'([^']*)',\s*'([^']*)'(?:,\s*(\{[^}]*\}))?\)/.exec(line);
    if (!m) continue;
    const opts = m[4] ?? "";
    out.push({ id: m[1], label: m[2], family: m[3], vision: /vision:\s*true/.test(opts), thinks: /thinks:\s*true/.test(opts) });
  }
  if (!out.length) throw new Error("no go() entries parsed from GO_MODELS");
  return out;
}

export function assertGoModel(id, models = loadGoModels()) {
  const m = models.find((x) => x.id === id);
  if (!m) throw new Error(`"${id}" is not an OpenCode Go model in app/lib/models.ts`);
  return m;
}
