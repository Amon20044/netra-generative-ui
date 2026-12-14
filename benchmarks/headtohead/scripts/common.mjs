// Shared constants and helpers for the head-to-head. Nothing here imports a competitor package, so it is safe to
// load in the process that holds the OpenCode key.
import { readFileSync, existsSync, appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = dirname(fileURLToPath(import.meta.url));           // benchmarks/headtohead/scripts
export const ROOT = join(HERE, "..");                                  // benchmarks/headtohead
export const REPO = join(ROOT, "../..");                               // repo root (read-only use)
export const SANDBOX = join(ROOT, "sandbox");
// H2H_RUN=<tag> writes a separate run under runs/<tag>/ (its own results, raw outputs, ledger and cap), leaving earlier runs intact.
export const RUN_TAG = process.env.H2H_RUN ? process.env.H2H_RUN.replace(/[^a-zA-Z0-9._-]+/g, "_") : "";
export const RESULTS = RUN_TAG ? join(ROOT, "runs", RUN_TAG, "results") : join(ROOT, "results");
// Raw outputs are kept out of the public repository. H2H_RAW points the offline steps at a folder of them kept elsewhere.
export const RAW = process.env.H2H_RAW || (RUN_TAG ? join(ROOT, "runs", RUN_TAG, "raw") : join(ROOT, "raw"));
export const PROMPTS_DIR = process.env.H2H_RUN ? join(ROOT, "runs", process.env.H2H_RUN.replace(/[^a-zA-Z0-9._-]+/g, "_"), "prompts") : join(ROOT, "prompts");
export const LEDGER = join(RESULTS, "ledger.jsonl");
export const ENDPOINT = "https://opencode.ai/zen/go/v1/chat/completions";

// Same max_tokens for every format and model. Temperature is NOT set (provider default), for every format.
export const MAX_TOKENS = 12000;
export const TIMEOUT_MS = 90_000;
export const HARD_CAP = 120;

// Models: OpenCode Go ids only, checked against app/lib/models.ts by lib/models.mjs.
export const MODELS = process.env.H2H_MODELS ? process.env.H2H_MODELS.split(",").map((m) => m.trim()).filter(Boolean) : ["deepseek-v4.1-flash", "claude-haiku-5-5", "gpt-6-luna"];

// The 8 prompts (from benchmarks/prompts/2d.json). Chosen to span tracker, calculator+chart, interactive state,
// dashboard, form validation, comparison table, timeline, quiz. 2d-01 is the flight tracker, required by the brief.
export const PROMPT_IDS = ["2d-01", "2d-02", "2d-04", "2d-05", "2d-07", "2d-09", "2d-12", "2d-14"];

// The formats that go live. Hashbrown, Tambo, A2UI, CopilotKit, AG-UI, MCP apps and mcp-ui have no generation test here (see README).
// netra-ui is Netra's component-only prompt (buildUiOnlyPrompt): one UI block and no prose, the counterpart of the other
// formats' library prompts. netra-flow is the chat pipeline, which also writes prose and follow-up chips.
export const LIVE_FORMATS = ["netra-flow", "netra-ui", "jsonrender-shadcn", "openui-lang", "html-control"];

export function loadPrompts() {
  const all = JSON.parse(readFileSync(join(REPO, "benchmarks/prompts/2d.json"), "utf8")).prompts;
  return PROMPT_IDS.map((id) => {
    const p = all.find((x) => x.id === id);
    if (!p) throw new Error(`prompt ${id} missing from benchmarks/prompts/2d.json`);
    return p;
  });
}

export function ledgerRows() {
  if (!existsSync(LEDGER)) return [];
  return readFileSync(LEDGER, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
/** Calls counted against the cap: every attempt, including retries. */
export function callsSpent() { return ledgerRows().filter((r) => r.status === "attempted").length; }
export function ledgerAppend(entry) {
  mkdirSync(RESULTS, { recursive: true });
  appendFileSync(LEDGER, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
}

export const slug = (s) => s.replace(/[^a-zA-Z0-9.-]+/g, "_");
export const rawPath = (format, model, promptId) => join(RAW, `${slug(format)}__${slug(model)}__${slug(promptId)}.json`);

/** Scrub any occurrence of a secret from text before it is stored. */
export function scrubSecret(text, secret) {
  const s = String(text ?? "");
  return secret && secret.length >= 6 ? s.split(secret).join("[redacted]") : s;
}
