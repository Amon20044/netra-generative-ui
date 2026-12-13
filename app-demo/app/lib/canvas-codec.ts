/**
 * The one encoding of a canvas, shared by the browser and the server: the artifact as JSON without its live-build state. A canvas is
 * stored under the SHA-256 of exactly these bytes, so the pointer and the content can never disagree, and equal canvases are stored once.
 */
import type { HtmlArtifact } from 'netra-engine/client';

export type CanvasKind = 'scene' | 'visual';
export const SHA256_RE = /^[0-9a-f]{64}$/;

export function canvasBody(artifact: HtmlArtifact): string {
  const { live: _live, ...rest } = artifact as HtmlArtifact & { live?: unknown };
  return JSON.stringify(rest);
}

export function canvasKind(artifact: Pick<HtmlArtifact, 'source'> | null | undefined): CanvasKind {
  return artifact?.source?.template === 'scene3d' ? 'scene' : 'visual';
}

export async function sha256Hex(text: string | Uint8Array): Promise<string> {
  const bytes = typeof text === 'string' ? new TextEncoder().encode(text) : text;
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** What the chat route needs from a stored canvas to edit it in place: a scene's spec, or a visual's title and html. */
export function canvasForEditing(body: string): { kind: CanvasKind; title?: string; data?: unknown; html?: string } | null {
  try {
    const a = JSON.parse(body) as HtmlArtifact;
    if (!a || typeof a !== 'object') return null;
    if (canvasKind(a) === 'scene') return a.source?.data ? { kind: 'scene', title: a.title, data: a.source.data } : null;
    return typeof a.html === 'string' && a.html ? { kind: 'visual', title: a.title, html: a.html } : null;
  } catch {
    return null;
  }
}
