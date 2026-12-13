// Shared helpers for the heavy suites: seeded randomness (so every failure is reproducible) and stream plumbing.
import { readArtifactStream } from "../../dist/stream/index.js";

export function rng(seed) {
  let a = (seed | 0) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const pick = (r, list) => list[Math.floor(r() * list.length)];
export const int = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 \n\t<>/\"'`&;:{}[]()=+-*%$#@!?.,_\\|~^é中😀\u0000‮";
export const junk = (r, max = 40) => Array.from({ length: int(r, 0, max) }, () => CHARS[Math.floor(r() * CHARS.length)]).join("");

/** Random JSON-ish garbage: deep, wide, hostile keys, numbers that are not numbers. */
export function garbage(r, depth = 0) {
  const t = int(r, 0, depth > 3 ? 4 : 8);
  switch (t) {
    case 0: return null;
    case 1: return r() < 0.5;
    case 2: return pick(r, [0, -1, 1e308, -1e308, NaN, Infinity, 0.5, 42, 1e-9, Number.MAX_SAFE_INTEGER]);
    case 3: return junk(r, 30);
    case 4: return pick(r, ["", "x", "rocket", "#fff", "javascript:alert(1)", "../../etc/passwd", "__proto__", "constructor", "<script>x</script>"]);
    case 5: return Array.from({ length: int(r, 0, 6) }, () => garbage(r, depth + 1));
    default: {
      const o = {};
      for (let i = 0, n = int(r, 0, 6); i < n; i++) o[pick(r, ["id", "type", "size", "pos", "rot", "scale", "asset", "params", "parts", "ops", "steps", "text", "focus", "labels", "height", "vars", "name", "min", "max", "value", "__proto__", "constructor", "of", "op", "count", "axis", "offset", "color", "material", "shader", "anim", "points", "formula", "materials", junk(r, 6)])] = garbage(r, depth + 1);
      return o;
    }
  }
}

export async function* chunks(text, size = 9) { for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size); }
export async function* chunksRandom(text, r) { for (let i = 0; i < text.length;) { const n = int(r, 1, 17); yield text.slice(i, i + n); i += n; } }
export const collect = async (response) => { const out = []; for await (const e of readArtifactStream(response)) out.push(e); return out; };
export const ctx = (query, extra = {}) => ({ query, turns: 0, hasData: false, hasTemplates: false, visuals: "always", ...extra });

/** Structural invariants every well-formed stream must satisfy, whatever the model said. */
export function assertWellFormed(events, assert) {
  const types = events.map((e) => e.type);
  assert.equal(types[0], "mode", "mode first");
  assert.equal(types.at(-1), "done", "done last");
  assert.ok(types.filter((t) => t === "done").length === 1, "exactly one done");
  const open = new Set(), started = new Set();
  let msgStarts = 0, msgDones = 0;
  for (const e of events) {
    if (e.type === "message_start") msgStarts++;
    if (e.type === "message_done") { msgDones++; assert.ok(msgStarts >= msgDones, "message_done after message_start"); }
    if (e.type === "artifact_start") { open.add(e.artifactId); started.add(e.artifactId); }
    if (e.type === "artifact_delta" || e.type === "artifact_snapshot") assert.ok(open.has(e.artifactId), "delta/snapshot only for a started artifact");
    if (e.type === "artifact_done") { assert.ok(open.has(e.artifactId), "done only for a started artifact"); open.delete(e.artifactId); }
    // A visual the server started and then judged unusable is removed: that finishes it too.
    if (e.type === "artifact_remove") open.delete(e.artifactId);
    if (e.type === "scene_build") assert.ok(started.has(e.artifactId), "scene_build only for a started artifact");
  }
  assert.equal(open.size, 0, "every started artifact is finished");
  assert.equal(msgStarts, msgDones, "every message is finished");
  const doneIdx = types.lastIndexOf("done");
  assert.ok(types.slice(0, doneIdx).every((t) => t !== "done"));
}

/** The finished spec of a 3D visual: the artifact's own data, or (for a scene that was built live) the final "set" step. */
export function finalSceneData(events, artifactId) {
  const start = events.find((e) => e.type === "artifact_start" && (!artifactId || e.artifactId === artifactId));
  if (!start) return undefined;
  const set = events.filter((e) => e.type === "scene_build" && e.artifactId === start.artifactId).flatMap((e) => e.ops).filter((o) => o.op === "set").at(-1);
  return set ? set.spec : start.data;
}
