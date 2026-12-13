/**
 * Parallel 3D: a modeler writes the scene while the composer writes the explanation. The composer marks where the model belongs with
 * SCENE_MARK; `spliceScene` merges the two into one text stream for FlowRun, so the scene goes through exactly the same parsing,
 * checks and review as one the composer wrote itself.
 */

import { WIKIMEDIA_USER_AGENT } from "../pipeline/wikipedia.js";

export const SCENE_MARK = "[[3D]]";

/** Added to the composer's direction: the 3D model is someone else's job; mark its place, explain around it. */
export const PARALLEL_COMPOSER_NOTE = `A 3D MODELER is building the 3D model for this answer while you write. Do NOT write a scene3d block. Write the explanation, and add a 2D visual only if it shows something a 3D model cannot (a cycle, a graph, a comparison, a calculation). Put the line ${SCENE_MARK} on its own line right after the paragraph that introduces the thing and its main parts: the interactive 3D model appears exactly there. Refer to it as "the 3D model" (the student can rotate it and play its steps). Never say you cannot make, render or show 3D, or offer "the next best thing": the real interactive 3D model is being built and appears at your marker.`;

/** Appended to the modeler's system prompt: one scene block and nothing else. */
export const MODELER_TASK = `MODELER TASK: another writer is explaining this question in prose right now; your only job is its 3D model. Reply with EXACTLY ONE <netra-ui title="..." use="scene3d">{json}</netra-ui> block for the student's latest question. Generate the model procedurally (no "asset" except the simulations and a VERIFIED MODEL named below) by following the METHOD step by step: write the "plan" graph first (root, joints, symmetry, repeats, what moves), then the body, then every part attached by anchors and parented, joints at the real pivots, one side mirrored, repeats as ops, rich detail and true materials, a clean transparent stage, motion on the rig roots. If the student attached a photo, it is THE reference: match its silhouette, proportions, colours and part layout. Add 3 to 5 narrated steps. Return NOTHING else: no prose, no Markdown.`;

/** The first complete scene3d block in a model reply, or null. */
export function extractSceneBlock(text: string): string | null {
  const m = /<netra-ui\b[^>]*\buse\s*=\s*["']scene3d["'][^>]*>[\s\S]*?<\/netra-ui>/i.exec(text);
  return m ? m[0] : null;
}

export interface SpliceOptions {
  /** Without a marker, the scene may go in at the first paragraph break after this many characters (default 900). */
  fallbackAfter?: number;
  /** Called once if the prose ends before the scene is ready (the stream then waits for it). */
  onWait?: () => void;
  /** Called with where the scene went: "marker", "paragraph", "end", or "skipped" (the composer drew its own, or the modeler failed). */
  onPlaced?: (where: "marker" | "paragraph" | "end" | "skipped") => void;
}

/**
 * The modeler's output as it arrives. The splice streams the scene block from it LIVE (the student watches the model being built, part
 * by part) as soon as the block has started and the prose has reached its place.
 */
export class SceneFeed {
  text = "";
  done = false;
  private waiters: Array<() => void> = [];
  push(chunk: string): void { this.text += chunk; this.wake(); }
  end(): void { this.done = true; this.wake(); }
  wait(): Promise<void> { return this.done ? Promise.resolve() : new Promise((r) => this.waiters.push(r)); }
  private wake(): void { const w = this.waiters.splice(0); w.forEach((f) => f()); }
  /** Where the scene block's opening tag starts, once the whole tag has arrived; -1 before that. */
  blockStart(): number { const m = OPEN_SCENE.exec(this.text); return m ? m.index : -1; }
  /** The complete block, once closed. */
  complete(): string | null { return extractSceneBlock(this.text); }
}
const OPEN_SCENE = /<netra-ui\b[^>]*\buse\s*=\s*["']scene3d["'][^>]*>/i;

const OPEN = /<netra-ui\b/gi;
const CLOSE = /<\/netra-ui>/gi;
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

/**
 * Merge the composer's text with the modeler's scene. At the marker (or the next paragraph break after it): a finished scene goes in
 * whole; a scene that has started streams in live while the prose waits (it keeps being written meanwhile and follows at once); a scene
 * that has not started yet lets the prose go on. Never inside another visual's block. The marker never reaches the reader. If the
 * composer drew its own 3D scene anyway, the modeler's is dropped. A Promise of the finished block is accepted too.
 */
export async function* spliceScene(composer: AsyncIterable<string>, scene: SceneFeed | Promise<string | null>, opts: SpliceOptions = {}): AsyncGenerator<string> {
  const fallbackAfter = opts.fallbackAfter ?? 900;
  let feed: SceneFeed;
  if (scene instanceof SceneFeed) feed = scene;
  else { feed = new SceneFeed(); scene.then((t) => { if (t) feed.push(t); feed.end(); }, () => feed.end()); }
  let buf = "", emitted = 0, depth = 0, armed = false, placed = false, ownScene = false;

  const out = (s: string): string => {
    emitted += s.length;
    depth = Math.max(0, depth + count(s, OPEN) - count(s, CLOSE));
    if (/\buse\s*=\s*["']scene3d["']/i.test(s)) ownScene = true;
    return s;
  };
  // The scene, from its opening tag to its closing tag, as fast as it arrives. Ends the block itself if the modeler stops mid-way.
  async function* live(where: "marker" | "paragraph" | "end"): AsyncGenerator<string> {
    placed = true;
    opts.onPlaced?.(where);
    const start = feed.blockStart();
    let sent = start;
    yield "\n\n";
    for (;;) {
      const close = feed.text.indexOf("</netra-ui>", start);
      const until = close >= 0 ? close + "</netra-ui>".length : feed.text.length;
      if (until > sent) { yield feed.text.slice(sent, until); sent = until; }
      if (close >= 0) break;
      if (feed.done) { yield "</netra-ui>"; break; }
      await feed.wait();
    }
    yield "\n\n";
  }
  const canStart = () => !placed && !ownScene && depth === 0 && feed.blockStart() >= 0;
  // The index just after the first blank line in `s` where no visual block is open (counting from the current depth), or -1.
  const paragraphBreak = (s: string): number => {
    let d = depth;
    for (let i = 0; i < s.length - 1; i++) {
      if (s.startsWith("<netra-ui", i)) d++;
      else if (s.startsWith("</netra-ui>", i)) d = Math.max(0, d - 1);
      else if (d === 0 && s[i] === "\n" && s[i + 1] === "\n") return i + 2;
    }
    return -1;
  };

  for await (const chunk of composer) {
    buf += chunk;
    if (!placed) {
      const i = buf.indexOf(SCENE_MARK);
      if (i >= 0) {
        const before = buf.slice(0, i);
        buf = buf.slice(i + SCENE_MARK.length);
        if (before) yield out(before);
        armed = true;
        if (canStart()) yield* live("marker");
      }
    } else if (buf.includes(SCENE_MARK)) buf = buf.split(SCENE_MARK).join("");
    // Hold back what could be the start of a marker split across chunks.
    let keep = 0;
    for (let k = Math.min(SCENE_MARK.length - 1, buf.length); k > 0; k--) if (SCENE_MARK.startsWith(buf.slice(-k))) { keep = k; break; }
    let text = buf.slice(0, buf.length - keep);
    buf = buf.slice(buf.length - keep);
    if (canStart() && (armed || (emitted >= fallbackAfter && feed.complete()))) {
      const j = paragraphBreak(text);
      if (j >= 0) {
        yield out(text.slice(0, j));
        text = text.slice(j);
        yield* live("paragraph");
      }
    }
    if (text) yield out(text);
  }
  if (buf) yield out(buf.split(SCENE_MARK).join(""));
  if (placed) return;
  if (ownScene) { opts.onPlaced?.("skipped"); return; }
  if (!feed.done && feed.blockStart() < 0) opts.onWait?.();
  while (feed.blockStart() < 0 && !feed.done) await feed.wait();
  if (feed.blockStart() >= 0) yield* live("end");
  else opts.onPlaced?.("skipped");
}

export interface ReferenceImage { url: string; title: string; page: string; mediaType: string; base64: string }

/**
 * A reference photo of the subject for the modeler (when its model can see): the lead image of the best-matching Wikipedia article,
 * fetched as a small thumbnail. Only the topic words are sent. Null when there is no clear subject, no image, or anything fails; the
 * modeler then works from text alone.
 */
export async function referenceImage(topic: string, opts: { signal?: AbortSignal; fetch?: typeof fetch; lang?: string; timeoutMs?: number; userAgent?: string } = {}): Promise<ReferenceImage | null> {
  const t = topic.trim().slice(0, 120);
  if (t.length < 3) return null;
  const doFetch = opts.fetch ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 2500);
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  // Wikimedia throttles agents without contact details (see WIKIMEDIA_USER_AGENT).
  const agent = opts.userAgent?.trim().slice(0, 200) || WIKIMEDIA_USER_AGENT;
  const headers = { accept: "application/json", "user-agent": agent, "api-user-agent": agent };
  try {
    const lang = /^[a-z]{2,3}$/.test(opts.lang ?? "en") ? (opts.lang ?? "en") : "en";
    const params = new URLSearchParams({ action: "query", format: "json", origin: "*", generator: "search", gsrsearch: t, gsrlimit: "3", prop: "pageimages|info", piprop: "thumbnail|name", pithumbsize: "640", inprop: "url", redirects: "1" });
    const res = await doFetch(`https://${lang}.wikipedia.org/w/api.php?${params}`, { signal: controller.signal, headers });
    if (!res.ok) return null;
    const json = (await res.json()) as { query?: { pages?: Record<string, { index?: number; title?: string; fullurl?: string; thumbnail?: { source?: string } }> } };
    // The article whose title shares the most words with the subject ("Fighter aircraft" for "fighter jet", not a news page), then rank.
    const words = new Set(t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
    const overlap = (title = "") => title.toLowerCase().split(/[^a-z0-9]+/).filter((w) => words.has(w) || [...words].some((x) => x.length > 4 && (w.startsWith(x.slice(0, 5)) || x.startsWith(w.slice(0, 5))))).length;
    const page = Object.values(json.query?.pages ?? {})
      .filter((p) => p.thumbnail?.source && /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(p.thumbnail.source))
      .sort((a, b) => overlap(b.title) - overlap(a.title) || (a.index ?? 99) - (b.index ?? 99))[0];
    if (!page?.thumbnail?.source) return null;
    const img = await doFetch(page.thumbnail.source, { signal: controller.signal, headers: { "user-agent": headers["user-agent"] } });
    const mediaType = (img.headers.get("content-type") ?? "").split(";")[0]!.trim();
    if (!img.ok || !/^image\/(jpeg|png|webp|gif)$/.test(mediaType)) return null;
    const bytes = new Uint8Array(await img.arrayBuffer());
    if (!bytes.length || bytes.length > 600_000) return null;
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { url: page.thumbnail.source, title: page.title ?? t, page: page.fullurl ?? "", mediaType, base64: btoa(bin) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}
