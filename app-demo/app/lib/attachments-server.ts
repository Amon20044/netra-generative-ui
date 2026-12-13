/**
 * Attachments on the server: validate what the browser sent, then fold it into the latest user message (text for PDFs and documents,
 * image parts for models that can see) and into the answer's data (CSV / JSON become `data.uploads.<name>`, bindable with source=).
 * Everything is bounded; nothing here trusts the client.
 */

export interface PreparedAttachments {
  /** Text appended to the user's message (document text, data previews, notes). */
  text: string;
  /** Images for the model, as base64 + media type. */
  images: Array<{ base64: string; mediaType: string; name: string }>;
  /** Parsed data files by safe key. */
  uploads: Record<string, unknown>;
  /** Images that were dropped because the chosen model cannot see. */
  droppedImages: number;
  /** Characters of document text added (counted toward the free model's input budget). */
  chars: number;
}

const IMAGE_RE = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/;
export const keyFor = (name: string) => (name.toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "file") + (/\.([a-z0-9]+)$/i.exec(name)?.[1] ? `_${/\.([a-z0-9]+)$/i.exec(name)![1].toLowerCase()}` : "");

export function prepareAttachments(raw: unknown, options: { vision: boolean }): PreparedAttachments {
  const out: PreparedAttachments = { text: "", images: [], uploads: {}, droppedImages: 0, chars: 0 };
  if (!Array.isArray(raw)) return out;
  const blocks: string[] = [];
  let textBudget = 120_000;
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== "object") continue;
    const a = item as Record<string, unknown>;
    const name = typeof a.name === "string" ? a.name.replace(/[\r\n]/g, " ").slice(0, 120) : "file";
    if (a.kind === "image") {
      const m = typeof a.dataUrl === "string" && a.dataUrl.length <= 4_000_000 ? IMAGE_RE.exec(a.dataUrl) : null;
      if (!m || out.images.length >= 4) continue;
      if (!options.vision) { out.droppedImages++; continue; }
      out.images.push({ mediaType: m[1], base64: m[2], name });
      continue;
    }
    const text = typeof a.text === "string" ? a.text.slice(0, Math.min(60_000, Math.max(0, textBudget))) : "";
    textBudget -= text.length;
    out.chars += text.length;
    const note = typeof a.note === "string" ? a.note.slice(0, 80) : "";
    if (a.kind === "data") {
      let size = 0;
      try { size = JSON.stringify(a.data ?? null).length; } catch { size = Infinity; }
      if (a.data !== undefined && size <= 400_000) {
        const key = keyFor(name);
        out.uploads[key] = a.data;
        blocks.push(`--- Attached data: ${name}${note ? ` (${note})` : ""}. The full data is available to visuals as data.uploads.${key} (render it with source="data.uploads.${key}" so every value is exact). First lines:\n${text}`);
      } else if (text) blocks.push(`--- Attached: ${name}${note ? ` (${note})` : ""}\n${text}`);
      continue;
    }
    if (text) blocks.push(`--- Attached: ${name}${note ? ` (${note})` : ""}\n${text}`);
  }
  if (out.images.length) blocks.unshift(`(${out.images.length} image${out.images.length === 1 ? "" : "s"} attached: ${out.images.map((i) => i.name).join(", ")}. Look at ${out.images.length === 1 ? "it" : "them"} carefully and answer from what you see.)`);
  if (out.droppedImages) blocks.unshift(`(The user attached ${out.droppedImages} image${out.droppedImages === 1 ? "" : "s"}, but the selected model cannot see images. Say so briefly and suggest switching to a model marked with the image icon; answer whatever you can from the text.)`);
  out.text = blocks.join("\n\n");
  return out;
}
