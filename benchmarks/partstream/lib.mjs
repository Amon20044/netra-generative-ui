// Shared pieces of Netra PartStream: arguments, the model endpoint, the engine under test, file locations.
// Any OpenAI-compatible chat endpoint works. The key is read from the environment inside this process and only sent in the
// Authorization header. It is never printed or written to a result file.
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

export const HERE = dirname(fileURLToPath(import.meta.url));

/** --name value, or --name=value, or the default. A bare --flag is true. */
export function arg(name, dflt) {
  const argv = process.argv;
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return dflt;
  const next = argv[i + 1];
  return next === undefined || next.startsWith("--") ? true : next;
}

/** The endpoint: PARTSTREAM_BASE_URL (or OPENAI_BASE_URL), key PARTSTREAM_API_KEY (or OPENAI_API_KEY). */
export function endpoint() {
  const base = String(arg("base-url", process.env.PARTSTREAM_BASE_URL || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1")).replace(/\/$/, "");
  const key = process.env.PARTSTREAM_API_KEY || process.env.OPENAI_API_KEY || "";
  return { base, key };
}

/** The engine under test: the package folder given with --pkg, this repo's packages/netra-engine by default. It must be built. */
export async function loadEngine() {
  const pkg = resolve(String(arg("pkg", join(HERE, "../../packages/netra-engine"))));
  if (!existsSync(join(pkg, "dist/index.js"))) throw new Error(`no built engine in ${pkg} (run npm run build there)`);
  const imp = (p) => import(pathToFileURL(join(pkg, p)).href);
  return {
    pkg, rev: engineRev(pkg),
    root: await imp("dist/index.js"), server: await imp("dist/server/index.js"), stream: await imp("dist/stream/index.js"),
    srcdoc: await imp("dist/iframe/iframeSrcDoc.js"), spec: await imp("dist/three/spec.js"),
  };
}

/** Which engine build ran: version, git commit of its repo (+dirty for uncommitted changes), and a hash of the built files that draw and check scenes. */
export function engineRev(pkg) {
  const version = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")).version;
  let commit = null;
  try {
    commit = execFileSync("git", ["-C", pkg, "rev-parse", "--short", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (execFileSync("git", ["-C", pkg, "status", "--porcelain", "--", "."], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()) commit += "+dirty";
  } catch { /* installed from npm: no repo */ }
  const h = createHash("sha256");
  for (const f of ["dist/three/spec.js", "dist/three/patch.js", "dist/three/inspect.js", "dist/three/engine.generated.js", "dist/server/createFlowStream.js", "dist/prompts/flowPrompt.js"]) if (existsSync(join(pkg, f))) h.update(readFileSync(join(pkg, f)));
  return { version, commit, build: h.digest("hex").slice(0, 12) };
}

export const slugModel = (m) => String(m).replace(/[^a-zA-Z0-9.-]+/g, "_");
/** runs/<model>-<set>-<format>[-<run>] */
export const runDir = (model, set, format, run) => join(HERE, "runs", `${slugModel(model)}-${set}-${format}${run ? `-${run}` : ""}`);
export const ask = (p) => `Build a 3D model. ${p.prompt}`;

/** Median and 90th percentile (nearest rank) of the numbers in a list. */
export function quantiles(xs) {
  const s = xs.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return { median: null, p90: null, n: 0 };
  const at = (q) => s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)];
  return { median: at(0.5), p90: at(0.9), n: s.length };
}

/**
 * One streamed chat completion against the endpoint, yielding text deltas. Every call is counted (time to the first token, total time,
 * tokens when the endpoint reports usage) and its whole reply is kept, so a result can be traced to what the model wrote.
 */
export function streamingChat({ model, temperature, reasoning, maxTokens = 16000, stats, usage = true }) {
  const { base, key } = endpoint();
  return async function* ({ system, messages, temperature: t, abortSignal }) {
    stats.calls++;
    const log = { asked: String(messages?.at(-1)?.content ?? "").slice(0, 400), reply: "", t0: performance.now(), ttftMs: null, ms: null };
    stats.replies.push(log);
    const body = {
      model, stream: true, temperature: t ?? temperature, max_tokens: maxTokens,
      messages: [...(system ? [{ role: "system", content: system }] : []), ...(messages ?? []).map((m) => ({ role: m.role, content: typeof m.content === "string" ? m.content : (m.content ?? []).filter((x) => x?.type === "text").map((x) => x.text).join("\n") }))],
      ...(usage ? { stream_options: { include_usage: true } } : {}),
      ...(reasoning ? { reasoning_effort: reasoning } : {}),
    };
    const res = await fetch(`${base}/chat/completions`, { method: "POST", signal: abortSignal, headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body) });
    if (!res.ok || !res.body) { const why = `HTTP ${res.status}`; stats.errors.push(why); throw new Error(`model call failed: ${why}`); }
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let cut;
      while ((cut = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, cut).trim(); buf = buf.slice(cut + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        let j; try { j = JSON.parse(data); } catch { continue; }
        if (j.usage) { stats.promptTokens += j.usage.prompt_tokens ?? 0; stats.completionTokens += j.usage.completion_tokens ?? 0; stats.reportedUsage = true; }
        const delta = j.choices?.[0]?.delta?.content;
        if (typeof delta === "string" && delta) { log.ttftMs ??= Math.round(performance.now() - log.t0); log.reply += delta; yield delta; }
      }
    }
    log.ms = Math.round(performance.now() - log.t0);
  };
}

/** What the package can say about a scene without a browser: problems it measures, and inputs it could not use. */
export function measure(root, spec) {
  if (!spec || typeof spec !== "object") return null;
  try {
    const scene = root.normalizeScene3D(spec);
    if (!scene) return { problems: null, note: "the scene could not be read" };
    const issues = root.inspectScene(scene).issues.filter((i) => i.severity !== "info");
    const lost = root.normalizeScene3DReport(spec).repairs.filter((r) => r.kind === "lost");
    return { parts: scene.parts?.length ?? null, problems: issues.length + lost.length, issues: issues.map((i) => `${i.rule}: ${i.message}`).slice(0, 20), lost: lost.map((r) => r.message ?? String(r)).slice(0, 20) };
  } catch (e) { return { problems: null, note: String(e?.message ?? e).slice(0, 200) }; }
}
