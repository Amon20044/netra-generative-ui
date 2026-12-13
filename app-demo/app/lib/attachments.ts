/**
 * Files a user attaches to a message, read in the browser:
 * - images: resized (longest side 1600px) and sent to models that can see;
 * - PDFs: their text (pdf.js, loaded only when a PDF is attached);
 * - CSV / TSV / JSON: parsed into data the answer can build tables, charts, dashboards or 3D from (bound, not retyped);
 * - text, Markdown, HTML, XML, YAML, logs: their text;
 * - 3D models (glTF/GLB, OBJ, STL, PLY, FBX, Collada, 3MF, USDZ, with their textures): opened and measured here, shown in the chat, and
 *   described to the AI. They never leave the device (see model-import.ts).
 */
import { MODEL_ACCEPT } from "./model-import";

export type Attachment =
  | { kind: "image"; name: string; dataUrl: string; size: number }
  | { kind: "text"; name: string; text: string; note?: string; size: number }
  | { kind: "data"; name: string; data: unknown; text: string; note?: string; size: number }
  | { kind: "model"; name: string; text: string; note: string; size: number };

export const ACCEPT = `image/png,image/jpeg,image/webp,image/gif,application/pdf,.pdf,.csv,.tsv,.json,.jsonl,.ndjson,.geojson,.txt,.md,.markdown,.html,.htm,.xml,.yaml,.yml,.log,${MODEL_ACCEPT}`;
/** Files are read on this device, so they can be big; what reaches the AI is bounded (text clipped, data rows capped). */
export const LIMITS = { files: 12, images: 4, textChars: 60_000, totalTextChars: 120_000, bytes: 100 * 1024 * 1024, imageSide: 1600, rows: 20_000 } as const;

const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const PDFJS_WORKER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";

/** Parse CSV/TSV with quoted fields, escaped quotes and newlines inside quotes. Numbers become numbers. */
export function parseDelimited(text: string, delimiter = ","): Array<Record<string, string | number>> {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  if (rows.length < 2) return [];
  const head = rows[0].map((h, i) => h.trim() || `column ${i + 1}`);
  return rows.slice(1, LIMITS.rows + 1).map((r) => Object.fromEntries(head.map((h, i) => {
    const v = (r[i] ?? "").trim();
    const n = v !== "" && /^-?[\d,]*\.?\d+(e[-+]?\d+)?%?$/i.test(v.replace(/^\$/, "")) ? Number(v.replace(/[$,%]/g, "")) : NaN;
    return [h, Number.isFinite(n) ? n : v];
  })));
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n…(cut at ${n.toLocaleString()} characters)` : s);

async function resizeImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LIMITS.imageSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale)), h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot read images.");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const png = file.type === "image/png" && file.size < 600_000;
  return canvas.toDataURL(png ? "image/png" : "image/jpeg", 0.86);
}

async function pdfText(file: File): Promise<{ text: string; pages: number }> {
  const pdfjs = (await import(/* @vite-ignore */ /* webpackIgnore: true */ PDFJS)) as {
    GlobalWorkerOptions: { workerSrc: string };
    getDocument: (src: { data: ArrayBuffer }) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: Array<{ str?: string; hasEOL?: boolean }> }> }> }> };
  };
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const out: string[] = [];
  let total = 0;
  for (let p = 1; p <= doc.numPages && total < LIMITS.textChars; p++) {
    const content = await (await doc.getPage(p)).getTextContent();
    const line = content.items.map((it) => (it.str ?? "") + (it.hasEOL ? "\n" : " ")).join("").replace(/[ \t]+\n/g, "\n").trim();
    if (line) { out.push(`[page ${p}]\n${line}`); total += line.length; }
  }
  return { text: out.join("\n\n"), pages: doc.numPages };
}

/** Read one file into an attachment. Throws a readable error for unsupported or unreadable files. */
export async function readAttachment(file: File): Promise<Attachment> {
  if (file.size > LIMITS.bytes) throw new Error(`${file.name} is larger than 100 MB.`);
  const name = file.name.slice(0, 120) || "file";
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  if (file.type.startsWith("image/")) return { kind: "image", name, dataUrl: await resizeImage(file), size: file.size };
  if (file.type === "application/pdf" || ext === "pdf") {
    const { text, pages } = await pdfText(file);
    if (!text.trim()) throw new Error(`${name} has no selectable text (it may be a scan).`);
    return { kind: "text", name, text: clip(text, LIMITS.textChars), note: `PDF, ${pages} page${pages === 1 ? "" : "s"}`, size: file.size };
  }
  const raw = await file.text();
  if (ext === "csv" || ext === "tsv" || file.type === "text/csv") {
    const rows = parseDelimited(raw, ext === "tsv" || (raw.split("\n")[0] ?? "").includes("\t") ? "\t" : ",");
    if (!rows.length) return { kind: "text", name, text: clip(raw, LIMITS.textChars), size: file.size };
    const total = raw.split(/\r?\n/).filter((l) => l.trim()).length - 1;
    const capped = total > rows.length ? ` (first ${rows.length.toLocaleString()} of ${total.toLocaleString()})` : "";
    return { kind: "data", name, data: rows, text: clip(raw.split(/\r?\n/).slice(0, 40).join("\n"), 6000), note: `${rows.length.toLocaleString()} rows × ${Object.keys(rows[0]).length} columns${capped}`, size: file.size };
  }
  if (ext === "jsonl" || ext === "ndjson") {
    const items: unknown[] = [];
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try { items.push(JSON.parse(line)); } catch { throw new Error(`${name} has a line that is not valid JSON.`); }
      if (items.length >= LIMITS.rows) break;
    }
    return { kind: "data", name, data: items, text: clip(raw.split(/\r?\n/).slice(0, 30).join("\n"), 6000), note: `${items.length.toLocaleString()} records`, size: file.size };
  }
  if (ext === "json" || ext === "geojson" || file.type === "application/json") {
    try {
      const data = JSON.parse(raw) as unknown;
      const note = Array.isArray(data) ? `${data.length.toLocaleString()} items` : data && typeof data === "object" ? `${Object.keys(data).length} fields` : "JSON";
      return { kind: "data", name, data, text: clip(raw, 6000), note, size: file.size };
    } catch {
      throw new Error(`${name} is not valid JSON.`);
    }
  }
  if (/^(txt|md|markdown|html?|xml|ya?ml|log)$/.test(ext) || file.type.startsWith("text/")) return { kind: "text", name, text: clip(raw, LIMITS.textChars), size: file.size };
  throw new Error(`${name}: this file type is not supported yet (images, PDF, CSV, JSON, text and 3D model files are).`);
}

/** What travels to the server for one message (images only on the turn they were attached; data and text stay for the chat). */
export function wireAttachments(list: Attachment[]): Array<Record<string, unknown>> {
  let budget: number = LIMITS.totalTextChars;
  return list.map((a) => {
    if (a.kind === "image") return { kind: "image", name: a.name, dataUrl: a.dataUrl };
    // A 3D model travels as its description only; the file stays on the device.
    if (a.kind === "model") return { kind: "text", name: a.name, text: a.text, note: a.note };
    const text = a.text.slice(0, Math.max(0, budget));
    budget -= text.length;
    return a.kind === "data" ? { kind: "data", name: a.name, data: a.data, text, note: a.note } : { kind: "text", name: a.name, text, note: a.note };
  });
}

export const describeAttachment = (a: Attachment) => (a.kind === "image" ? "image" : a.note ?? (a.kind === "data" ? "data" : "text"));

/** Images the user attached in this tab, by file name, so their turn can show the picture (kept for the session, never uploaded). */
const shownImages = new Map<string, string>();
const IMG_KEY = (name: string) => `netra.img.${name}`;
export function rememberImage(name: string, dataUrl: string): void {
  shownImages.set(name, dataUrl);
  try { sessionStorage.setItem(IMG_KEY(name), dataUrl); } catch { /* full or unavailable: the in-memory copy still shows */ }
}
export function attachedImage(name: string): string | undefined {
  const hit = shownImages.get(name);
  if (hit) return hit;
  try { return sessionStorage.getItem(IMG_KEY(name)) ?? undefined; } catch { return undefined; }
}
