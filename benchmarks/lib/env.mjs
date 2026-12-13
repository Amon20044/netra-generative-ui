// Secret-safe access to the OpenCode Go key. The key is read here, inside the process, and is only ever passed to
// the request header of https://opencode.ai/zen/go/v1. It is never printed, logged, or written to a result file.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const DEV_VARS = join(dirname(fileURLToPath(import.meta.url)), "../../.dev.vars");
export const KEY_NAME = "OPENCODE_API_KEY";

/** Parse NAME=value lines (optional `export `, optional quotes). Returns a Map. Comments and blanks are skipped. */
export function parseEnvText(text) {
  const map = new Map();
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    map.set(m[1], v);
  }
  return map;
}

/** The key, or null. Process env wins over the .dev.vars file. Never logs. */
export function readOpencodeKey(file = DEV_VARS) {
  const fromEnv = process.env[KEY_NAME];
  if (fromEnv && fromEnv.trim()) return fromEnv.trim();
  if (!existsSync(file)) return null;
  const v = parseEnvText(readFileSync(file, "utf8")).get(KEY_NAME);
  return v && v.trim() ? v.trim() : null;
}

/** Replace any secret occurrence in a string before it is stored or printed. */
export function scrub(text, secrets = []) {
  let out = String(text ?? "");
  for (const s of secrets) if (s && s.length >= 6) out = out.split(s).join("[redacted]");
  return out;
}
