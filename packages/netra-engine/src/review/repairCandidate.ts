import { StreamingFlowParser } from "../artifacts/flowParser.js";
import { repairJson } from "../utils/repairJson.js";
import { applyHtmlEdits, extractEdits, isPlausibleRewrite } from "../artifacts/htmlEdits.js";
import { cleanArtifactHtml } from "../artifacts/artifactEnvelope.js";
import { sanitizeHtml } from "../sanitizer/sanitizeHtml.js";
import { destructiveChange } from "../three/patch.js";
import type { Scene3DSpec } from "../three/spec.js";

/** Both review endpoints compare the actual, sanitized output of one complete repair. */
export function htmlRepairCandidate(original: string, reply: string, sanitize: Parameters<typeof sanitizeHtml>[1], options: { /** Keep the edits that apply when others do not. Only for callers that measure the result. */ partial?: boolean } = {}) {
  const edits = extractEdits(reply);
  const result = edits ? applyHtmlEdits(original, edits) : undefined;
  const failed = result?.report.filter((r) => !r.ok).map((r) => `#${r.index} ${r.op}: ${r.message}`) ?? [];
  if (failed.length && (!options.partial || !result?.changed)) return { html: original, failed };
  const html = sanitizeHtml(result?.html ?? cleanArtifactHtml(reply), sanitize).html;
  if (!isPlausibleRewrite(original, html)) return { html: original, failed: ["the reply did not preserve the visual"] };
  return { html, ...(result ? { edits: result.report.length - failed.length } : {}), ...(failed.length ? { failed } : {}) };
}

/** A critic cannot erase a defect by removing the authored node that had it. */
export function sceneRepairDamage(before: Scene3DSpec, after: Scene3DSpec): string[] {
  const parts = new Set((after.graph?.parts ?? after.parts ?? []).map((p) => p.id));
  const lost = (before.graph?.parts ?? before.parts ?? []).filter((p) => !parts.has(p.id));
  return [...destructiveChange(before, after), ...lost.map((p) => `removed node ${p.id}`)];
}

/** A repair reply can address only the requested targets. Validate every envelope before applying any. */
export function readRepairBlocks(reply: string, targets: ReadonlyMap<string, "html" | "scene">): Array<{ id: string; edits: unknown[] }> {
  const parser = new StreamingFlowParser();
  const text = reply.trim().replace(/^```(?:html|json)?\s*\n([\s\S]*?)\n```$/i, "$1").trim();
  // A bare array has an unambiguous destination only for a single-target request.
  if (text.startsWith("[") && targets.size === 1) {
    // Repaired JSON is accepted, but a cut-off list is not: half an edit list must never be applied.
    const parsed = repairJson<unknown[]>(text, { expect: "array" });
    if (parsed.ok && !parsed.truncated && Array.isArray(parsed.value) && parsed.value.length) return [{ id: [...targets.keys()][0]!, edits: parsed.value }];
    return [];
  }
  const events = [...parser.feed(text), ...parser.flush()];
  const seen = new Set<string>();
  const blocks: Array<{ id: string; edits: unknown[] }> = [];
  let id = "", body = "";
  for (const e of events) {
    if (e.kind === "text" && e.delta.trim()) return [];
    if (e.kind === "open") {
      id = (e.attrs.edit ?? "").trim();
      const type = targets.get(id);
      if (!type || seen.has(id) || e.block !== "ui" || e.attrs.data || e.attrs.source) return [];
      if (e.attrs.use && !(e.attrs.use === "scene3d" && type === "scene")) return [];
      seen.add(id);
      body = "";
    }
    if (e.kind === "body") body += e.delta;
    if (e.kind === "close") {
      if (e.reconciled) return [];
      const parsed = repairJson(body, { expect: "array" });
      if (!parsed.ok || parsed.truncated) return [];
      const edits: unknown = parsed.value;
      if (!Array.isArray(edits) || !edits.length) return [];
      blocks.push({ id, edits });
    }
  }
  return blocks;
}
