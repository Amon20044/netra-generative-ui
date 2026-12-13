import { exactFixes } from "../three/spec.js";
import type { GenerateText } from "../types/server.js";
import type { SceneBuildOp } from "../types/stream.js";
import { normalizeScene3D, type Scene3DSpec } from "../three/spec.js";
import { applyScenePatch, describeScene } from "../three/patch.js";
import { textViews } from "../three/views.js";
import { inspectScene } from "../three/inspect.js";
import { diffParts } from "../three/liveDiff.js";
import { sceneEditingContext } from "../three/sceneContext.js";
import { buildScene3dRule } from "../prompts/flowPrompt.js";
import { builtinSources, prepareTemplateData } from "../templates/builtins.js";
import { TemplateRegistry } from "../templates/engine.js";
import { readRepairBlocks, sceneRepairDamage } from "../review/repairCandidate.js";

export interface SceneReviewInput {
  /** The scene as it is now (untrusted: normalised here). */
  scene: unknown;
  /** The id the client knows it by (used in the prompt and the result). */
  sceneId?: string;
  query?: string;
  /** What the tester found in a real browser (six-angle screenshots, interactions). */
  issues?: Array<{ rule?: string; severity?: string; message?: string }>;
  iteration?: number;
  /** How many rounds the client runs (default 3). */
  maxIterations?: number;
  /** The contact sheet the browser rendered (six views and animation frames in one labelled grid), as a data URL. */
  views?: unknown;
}

export interface SceneReviewResult {
  /** "ok": the builder confirms it is right. "fixed": patches were applied. "unchanged": nothing usable came back. */
  verdict: "ok" | "fixed" | "unchanged";
  spec: Scene3DSpec | null;
  /** The finished scene's markup (render it, or let the live steps crossfade to it). */
  html?: string;
  /** Live steps for the viewer: what changed, part by part, then the final scene. */
  ops?: SceneBuildOp[];
  report?: Array<{ ok: boolean; message: string }>;
}

const SYSTEM = (spec: Scene3DSpec, id: string) => `You are the BUILDER of a 3D scene, working with a TESTER who checks it in a real browser. You never rebuild: you fix the scene in place with small patches.
${sceneEditingContext([{ id, title: spec.title ?? "3D scene", spec }])}

${buildScene3dRule()}`;

/**
 * One round of the tester-builder loop for a 3D scene: the builder sees the scene drawn from three sides (text pictures of the real geometry),
 * its measurements and the tester's browser findings, and replies OK or patches. Patches are applied (CRUD on the scene graph), and the result
 * carries the live steps so the client animates the change in place. Never throws.
 */
export async function reviewSceneOnce(input: SceneReviewInput, generateText: GenerateText, abortSignal?: AbortSignal): Promise<SceneReviewResult> {
  const spec = normalizeScene3D(input.scene);
  if (!spec || !spec.parts?.length) return { verdict: "unchanged", spec };
  // A catalogue model is tested and deterministic: the review loop never rebuilds it (only an edit the user asks for may change it).
  if (spec.recipe || spec.asset) return { verdict: "ok", spec };
  const id = String(input.sceneId ?? "scene").replace(/[^\w-]/g, "").slice(0, 40) || "scene";
  const browser = (Array.isArray(input.issues) ? input.issues : []).slice(0, 16).filter((i) => i && i.severity !== "info" && typeof i.message === "string").map((i) => `- [${i.severity === "error" ? "error" : "warn"}] ${String(i.rule ?? "issue")}: ${String(i.message).slice(0, 200)}`);
  const geometry = inspectScene(spec).issues.map((i) => `- [${i.severity}] ${i.rule}: ${i.message}`);
  if (!browser.length && !geometry.length) return { verdict: "ok", spec };
  const rounds = Math.max(1, Math.min(8, Math.round(Number(input.maxIterations) || 3)));
  const round = Math.max(1, Math.min(rounds, Math.round(Number(input.iteration) || 1)));
  // the browser's contact sheet (validated: an image data URL of bounded size), and the exact fixes the geometry calls for
  const sheet = (Array.isArray(input.views) ? input.views : []).find((v): v is string => typeof v === "string" && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length <= 900_000);
  const exact = exactFixes(spec);
  const prompt = `Request: "${String(input.query ?? "").slice(0, 300)}". Review round ${round}.
${browser.length ? `The TESTER opened it in a real browser (six angles, interactions) and found:\n${browser.join("\n")}\n` : "The tester found no browser problems.\n"}${geometry.length ? `Geometry checks:\n${geometry.join("\n")}\n` : ""}
${sheet ? `A CONTACT SHEET is attached: the real render, top rows the six views (iso, front, side, top, back, left), lower rows the animation sampled over time (labels t = ...s). Look at it first: parts that separate or fly apart between frames, rotation about the wrong axis, a missing mirror twin, wheels lying flat, parts inside others, anything that does not look like the real thing.\n` : ""}${exact.length ? `EXACT FIXES computed from the geometry (apply as given): ${exact.map((x) => JSON.stringify(x.patches)).join(" ")}\n` : ""}How it looks (the real geometry drawn as text: letters are parts, see the legend):
${textViews(spec, 44).text}

Parts and measurements:
${describeScene(spec, 2600)}

If it is right and every finding is a false alarm, reply exactly: OK
Otherwise reply ONLY with <netra-ui use="scene3d" edit="${id}">[patches]</netra-ui> that fix the problems (attach with "@id.anchor", orient with "axis", bars with "span"; use only ids that exist). No prose.`;
  let reply = "";
  try {
    reply = String(await generateText({ system: SYSTEM(spec, id), prompt, temperature: 0.2, abortSignal, ...(sheet ? { images: [sheet] } : {}) }));
  } catch {
    return { verdict: "unchanged", spec };
  }
  // "OK" or nothing usable while the geometry still calls for exact fixes: apply those (they are measured, not opinions)
  let patches: unknown[] | undefined = reply.length > 64_000 ? undefined : (readRepairBlocks(reply, new Map([[id, "scene"]]))[0]?.edits as unknown[] | undefined);
  if (!patches && exact.length) patches = exact.flatMap((x) => x.patches);
  if (!patches) return reply.trim().toUpperCase() === "OK" ? { verdict: "ok", spec } : { verdict: "unchanged", spec };
  const result = applyScenePatch(spec, patches);
  if (!result.changed || !result.spec || result.report.length !== patches.length || result.report.some((r) => !r.ok))
    return { verdict: "unchanged", spec, report: result.report.map((r) => ({ ok: r.ok, message: r.message })) };
  const harm = sceneRepairDamage(spec, result.spec);
  if (harm.length) return { verdict: "unchanged", spec, report: harm.map((m) => ({ ok: false, message: `rejected: ${m}` })) };
  const sent = new Map((spec.parts ?? []).map((p) => [p.id, p]));
  const ops: SceneBuildOp[] = [...diffParts(sent, result.spec.parts ?? [], (result.spec.graph?.ops ?? []) as Array<Record<string, unknown>>), { op: "set", spec: result.spec as unknown as Record<string, unknown> }];
  const data = prepareTemplateData("scene3d", result.spec);
  const html = data === null ? undefined : new TemplateRegistry(builtinSources()).render("scene3d", data) ?? undefined;
  return { verdict: "fixed", spec: result.spec, html, ops, report: result.report.map((r) => ({ ok: r.ok, message: r.message })) };
}
