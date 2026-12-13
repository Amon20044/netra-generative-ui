// Live generation runner. OFF unless --live is passed. It imports NO competitor package: it reads the official system
// prompts from prompts/built.json (written by build-prompts.mjs), so the process that holds the key never loads them.
//
//   node benchmarks/headtohead/scripts/live.mjs --plan                       # list calls, send nothing
//   node benchmarks/headtohead/scripts/live.mjs --live [--formats a,b] [--models x,y] [--prompts 2d-01,...]
//
// Request (identical for every format and model except the system text):
//   model, messages [system, user], stream true, stream_options.include_usage true, max_tokens 12000,
//   NO temperature (provider default), reasoning_effort "none" for DeepSeek ids (as app/lib/providers.ts does).
// Limits: 90 s timeout per call (abort covers the whole stream). One retry, and only on a network error before the
// response starts or a reset mid-stream. Never on HTTP errors or timeouts. Hard cap 120 attempts, counting retries.
// Ledger: a line with status "attempted" is written BEFORE each fetch, so an interrupted run still counts.
// Resumable: a call whose raw file already says status "ok" is skipped and costs nothing.
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { pathToFileURL, fileURLToPath } from "node:url";
import { readOpencodeKey } from "../../lib/env.mjs";
import { normalizeUsage } from "../../lib/usage.mjs";
import { assertGoModel, loadGoModels } from "../../lib/models.mjs";
import {
  ENDPOINT, HARD_CAP, MAX_TOKENS, TIMEOUT_MS, MODELS, LIVE_FORMATS, PROMPT_IDS, PROMPTS_DIR, RAW,
  loadPrompts, callsSpent, ledgerAppend, rawPath, scrubSecret,
} from "./common.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const list = (v, d) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : d);

export function planCalls({ formats = LIVE_FORMATS, models = MODELS, promptIds = PROMPT_IDS } = {}) {
  const goIds = loadGoModels();
  for (const m of models) assertGoModel(m, goIds);
  const prompts = loadPrompts().filter((p) => promptIds.includes(p.id));
  const calls = [];
  // Interleaved: for each prompt and model, every format runs before the next prompt, so load affects all formats alike.
  for (const p of prompts) for (const model of models) for (const format of formats) calls.push({ format, model, promptId: p.id, prompt: p.prompt });
  return calls;
}

/** Machine state at a moment: 1-minute load, core count, free memory. Stored in every record. */
export function machineSnapshot() {
  return { loadavg: os.loadavg(), cpus: os.cpus().length, freeMemBytes: os.freemem(), totalMemBytes: os.totalmem(), at: new Date().toISOString() };
}

export function systemFor(built, format, promptId) {
  const f = built.formats[format];
  if (!f) throw new Error(`no built prompt for format ${format}`);
  return f.perPrompt ? f.perPrompt[promptId].system : f.static.system;
}

export function requestBody(call, system) {
  const body = {
    model: call.model,
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: MAX_TOKENS,
    messages: [{ role: "system", content: system }, { role: "user", content: call.prompt }],
  };
  if (/^deepseek/i.test(call.model)) body.reasoning_effort = "none";
  return body;
}

/** One streamed call. Returns the record. Never throws for provider or network failures. */
export async function streamCall(body, key) {
  const t0 = performance.now();
  const out = { status: "failed", httpStatus: null, error: null, networkError: false, ttfbMs: null, firstTokenMs: null, totalMs: null, chunks: [], text: "", reasoningChars: 0, finishReason: null, usageRaw: null };
  let res;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, "x-opencode-session": randomUUID(), "user-agent": "generative-ui-benchmark/1.0" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    out.totalMs = performance.now() - t0;
    if (e?.name === "TimeoutError" || e?.name === "AbortError") { out.status = "timeout"; out.error = "timed out after 90 s"; }
    else { out.status = "network_error"; out.networkError = true; out.error = scrubSecret(`fetch failed: ${e?.cause?.code ?? e?.message ?? e}`, key).slice(0, 200); }
    return out;
  }
  out.httpStatus = res.status;
  if (!res.ok || !res.body) {
    out.error = scrubSecret(await res.text().catch(() => ""), key).slice(0, 300) || `HTTP ${res.status}`;
    out.status = "http_error"; out.totalMs = performance.now() - t0;
    return out;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "", usage = null, cumulative = 0;
  for (;;) {
    let step;
    try { step = await reader.read(); } catch (e) {
      out.totalMs = performance.now() - t0;
      if (e?.name === "TimeoutError" || e?.name === "AbortError") { out.status = "timeout"; out.error = "stream timed out after 90 s"; }
      else { out.status = "network_error"; out.networkError = true; out.error = scrubSecret(`stream failed: ${e?.message ?? e}`, key).slice(0, 200); }
      out.partial = true;
      return out;
    }
    if (step.done) break;
    const now = performance.now() - t0;
    if (out.ttfbMs === null) out.ttfbMs = now;
    buf += dec.decode(step.value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      let ev; try { ev = JSON.parse(data); } catch { continue; }
      const choice = ev.choices?.[0];
      if (choice?.finish_reason) out.finishReason = choice.finish_reason;
      if (typeof choice?.delta?.reasoning_content === "string") out.reasoningChars += choice.delta.reasoning_content.length;
      const piece = choice?.delta?.content;
      if (typeof piece === "string" && piece.length) {
        if (out.firstTokenMs === null) out.firstTokenMs = now;
        out.text += piece; cumulative += piece.length;
        out.chunks.push({ t: Math.round(now), len: cumulative });
      }
      if (ev.usage) usage = ev.usage;
    }
  }
  out.totalMs = performance.now() - t0;
  out.usageRaw = usage;
  out.status = "ok";
  return out;
}

/** Runs the plan. `send` is injectable for tests; the default is the real endpoint. */
export async function runPlan(calls, { key, send = streamCall, built, log = console.log } = {}) {
  const summary = [];
  for (const c of calls) {
    const file = rawPath(c.format, c.model, c.promptId);
    if (existsSync(file) && JSON.parse(readFileSync(file, "utf8")).status === "ok") { summary.push({ ...c, outcome: "skipped (already ok)" }); continue; }
    const system = systemFor(built, c.format, c.promptId);
    const body = requestBody(c, system);
    let attempt = 0, rec = null, sentAt = null, machineBefore = null, machineAfter = null;
    for (;;) {
      if (callsSpent() >= HARD_CAP) throw new Error(`hard cap ${HARD_CAP} reached; stopping before ${c.format}/${c.model}/${c.promptId}`);
      attempt++;
      ledgerAppend({ kind: "call", status: "attempted", format: c.format, model: c.model, promptId: c.promptId, attempt, machine: machineSnapshot() });
      sentAt = new Date().toISOString();
      machineBefore = machineSnapshot();
      rec = await send(body, key);
      machineAfter = machineSnapshot();
      ledgerAppend({ kind: "call", status: "done", format: c.format, model: c.model, promptId: c.promptId, attempt, outcome: rec.status, httpStatus: rec.httpStatus, machineAfter });
      if (rec.networkError && attempt < 2) { log(`  network error on ${c.format}/${c.model}/${c.promptId}; one retry`); continue; }
      break;
    }
    const usage = normalizeUsage(rec.usageRaw);
    const raw = {
      format: c.format, model: c.model, promptId: c.promptId, userPrompt: c.prompt,
      status: rec.status, httpStatus: rec.httpStatus, error: rec.error, attempts: attempt, sentAt,
      systemChars: system.length, systemSha256: createHash("sha256").update(system).digest("hex"), maxTokens: MAX_TOKENS, temperature: "provider default (not sent)",
      reasoningEffort: body.reasoning_effort ?? null,
      timing: { ttfbMs: rec.ttfbMs, firstTokenMs: rec.firstTokenMs, totalMs: rec.totalMs },
      finishReason: rec.finishReason, reasoningChars: rec.reasoningChars,
      output: rec.text, outputChars: rec.text.length, chunks: rec.chunks,
      usageRaw: rec.usageRaw, usage,
      machine: { before: machineBefore, after: machineAfter, underLoad: machineBefore.loadavg[0] >= 2 * machineBefore.cpus },
    };
    mkdirSync(RAW, { recursive: true });
    writeFileSync(file, JSON.stringify(raw, null, 2) + "\n");
    summary.push({ ...c, outcome: rec.status, attempts: attempt, totalMs: rec.totalMs, outputChars: rec.text.length });
    log(`${c.format} | ${c.model} | ${c.promptId} -> ${rec.status}${rec.error ? ` (${rec.error.slice(0, 80)})` : ""} ${Math.round(rec.totalMs ?? 0)} ms, ${rec.text.length} chars`);
  }
  return summary;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const calls = planCalls({ formats: list(arg("formats"), LIVE_FORMATS), models: list(arg("models"), MODELS), promptIds: list(arg("prompts"), PROMPT_IDS) });
  const spent = callsSpent();
  console.log(`planned ${calls.length} calls; ledger shows ${spent} attempts already; cap ${HARD_CAP}`);
  if (spent + calls.length > HARD_CAP) { console.error("refusing: plan would exceed the cap"); process.exit(1); }
  if (!process.argv.includes("--live")) { console.log("dry run: nothing sent. Add --live to send."); process.exit(0); }
  const key = readOpencodeKey();
  if (!key) { console.error("OPENCODE_API_KEY not found (process env or .dev.vars). Nothing sent."); process.exit(1); }
  const built = JSON.parse(readFileSync(join(PROMPTS_DIR, "built.json"), "utf8"));
  await runPlan(calls, { key, built });
  console.log(`done. ledger attempts now ${callsSpent()} of ${HARD_CAP}`);
}
