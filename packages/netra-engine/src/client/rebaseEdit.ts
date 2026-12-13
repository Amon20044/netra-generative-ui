import { applyHtmlEdits } from "../artifacts/htmlEdits.js";
import { applyScenePatch } from "../three/patch.js";
import { builtinSources, prepareTemplateData } from "../templates/builtins.js";
import { renderTemplate } from "../templates/engine.js";
import type { HtmlArtifact } from "../types/artifact.js";
import type { ArtifactReplaceEvent } from "../types/stream.js";

/** HTML edit ops that are safe to re-apply in the browser without the server's sanitiser: they cannot add markup. */
const SAFE_HTML_OPS = new Set(["text", "remove"]);

/**
 * An edit was computed on an older copy of a visual (a review fix landed while the request was in flight). Re-apply the edit's own
 * operations to the newer copy. Returns the rebased visual, or null when that is not clean: then the newer copy is kept and the
 * edit is reported as a conflict (ask again), never silently lost and never allowed to overwrite newer work.
 * - Scene patches are JSON and re-render through the scene template: rebased when every patch still applies.
 * - HTML edits are rebased only when they cannot introduce markup (text, remove); anything else is a conflict.
 */
export function rebaseEdit(current: HtmlArtifact, ev: ArtifactReplaceEvent, templates: Record<string, string> = {}): { html: string; source?: { template: string; data: unknown } } | null {
  const edits = Array.isArray(ev.edits) ? ev.edits : [];
  if (!edits.length) return null;
  try {
    if (ev.editKind === "html") {
      if (!edits.every((e) => e && typeof e === "object" && SAFE_HTML_OPS.has(String((e as { op?: unknown }).op)))) return null;
      const r = applyHtmlEdits(current.html || current.snapshot || "", edits as Parameters<typeof applyHtmlEdits>[1]);
      return r.changed && r.report.every((x) => x.ok) ? { html: r.html } : null;
    }
    if (ev.editKind === "scene") {
      const spec = current.source?.template === "scene3d" ? current.source.data : null;
      if (!spec) return null;
      const r = applyScenePatch(spec, edits);
      if (!r.changed || !r.report.every((x) => x.ok) || !r.spec) return null;
      const src = templates.scene3d ?? builtinSources().scene3d;
      const data = src ? prepareTemplateData("scene3d", r.spec) : null;
      if (!src || data === null) return null;
      const html = renderTemplate(src, data);
      return html.trim() ? { html, source: { template: "scene3d", data } } : null;
    }
  } catch {
    /* fall through: a conflict */
  }
  return null;
}
