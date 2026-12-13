/**
 * Browser half of cloud storage. Each browser has a random device id (localStorage) that owns its chats until the visitor signs in;
 * signing in moves them to the account. A chat is saved with its canvases by content hash: bodies travel only for hashes the server has
 * not confirmed, and once confirmed a canvas also travels by pointer in chat requests (see `canvasRef` in useArtifactStream).
 */
import type { ChatMessage, HtmlArtifact } from 'netra-engine/client';
import { canvasBody, canvasKind, sha256Hex } from './canvas-codec';
import type { ChatSession } from './sessions';

const DEVICE_KEY = 'netra.device.v1';
const CONFIRMED_KEY = 'netra.cloud.confirmed.v1';
const MAX_CONFIRMED = 3000;

export function deviceId(): string {
  if (typeof window === 'undefined') return '';
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id || !/^[A-Za-z0-9_-]{16,128}$/.test(id)) {
      const bytes = crypto.getRandomValues(new Uint8Array(24));
      id = `d_${btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

const shaOf = new WeakMap<HtmlArtifact, string>();
let confirmed: Set<string> | null = null;
function confirmedSet(): Set<string> {
  if (confirmed) return confirmed;
  try { confirmed = new Set(JSON.parse(localStorage.getItem(CONFIRMED_KEY) || '[]') as string[]); } catch { confirmed = new Set(); }
  return confirmed;
}
function confirm(shas: Iterable<string>) {
  const set = confirmedSet();
  for (const s of shas) { set.delete(s); set.add(s); }
  const list = [...set].slice(-MAX_CONFIRMED);
  confirmed = new Set(list);
  try { localStorage.setItem(CONFIRMED_KEY, JSON.stringify(list)); } catch { /* storage full: pointers just stay inline */ }
}

/** For useArtifactStream's `canvasRef`: the stored hash of this exact artifact object, once the server has confirmed it. */
export function canvasRefOf(_id: string, artifact: HtmlArtifact): string | undefined {
  const sha = shaOf.get(artifact);
  return sha && confirmedSet().has(sha) ? sha : undefined;
}

export type SyncResult = 'saved' | 'unavailable' | 'failed';

/** Saves one chat. Two requests at most: pointers first, then the bodies the server asks for. */
export async function syncSession(session: ChatSession, headers: Record<string, string> = {}): Promise<SyncResult> {
  const artifacts = Object.values(session.artifacts ?? {}).filter((a) => a && a.status !== 'streaming' && (a.html || a.source));
  const entries = await Promise.all(artifacts.map(async (a) => {
    const body = canvasBody(a);
    let sha = shaOf.get(a);
    if (!sha) { sha = await sha256Hex(body); shaOf.set(a, sha); }
    return { id: a.id, sha256: sha, kind: canvasKind(a), title: a.title, body };
  }));
  // The live run workspace (narration, tool calls) is session-local; the cloud keeps the messages and their stages.
  const messages = session.messages.map(({ run: _run, ...m }: ChatMessage) => { void _run; return m; });
  const known = confirmedSet();
  const put = (withBody: (sha: string) => boolean) => fetch(`/api/chats/${encodeURIComponent(session.id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId(), ...headers },
    body: JSON.stringify({ title: session.title, createdAt: session.createdAt, messages, complete: true, canvases: entries.map(({ body, ...e }) => (withBody(e.sha256) ? { ...e, body } : e)) }),
  });
  try {
    let res = await put((sha) => !known.has(sha));
    if (res.status === 409) {
      const detail = await res.json().catch(() => null) as { code?: string; missing?: string[] } | null;
      if (detail?.code !== 'canvas_missing') return 'failed';
      const missing = new Set(detail.missing ?? []);
      res = await put((sha) => !known.has(sha) || missing.has(sha));
    }
    if(res.status===401 && headers["X-Netra-Account"])window.dispatchEvent(new Event("netra:expired"));
    if (res.status === 503 || res.status === 401) return 'unavailable';
    if (!res.ok) return 'failed';
    confirm(entries.map((e) => e.sha256));
    return 'saved';
  } catch {
    return 'failed';
  }
}

export interface CloudChat { id: string; title: string; createdAt: number; updatedAt: number; messageCount: number; canvases: number }

export async function listCloudChats(headers:Record<string,string>={}): Promise<CloudChat[] | null> {
  try {
    const res = await fetch('/api/chats', { cache:'no-store',headers: { 'X-Device-Id': deviceId(),...headers } });
    if (!res.ok) return null;
    return ((await res.json()) as { chats: CloudChat[] }).chats;
  } catch { return null; }
}

/** A cloud chat as a local session (artifacts from their stored bodies). Marks its hashes confirmed. */
export async function loadCloudChat(id: string, headers:Record<string,string>={}): Promise<ChatSession | null> {
  try {
    const res = await fetch(`/api/chats/${encodeURIComponent(id)}?bodies=1`, { cache:'no-store',headers: { 'X-Device-Id': deviceId(),...headers } });
    if (!res.ok) return null;
    const data = await res.json() as { chat: { id: string; title: string; createdAt: number; updatedAt: number }; messages: ChatMessage[]; canvases: Array<{ id: string; sha256: string }>; artifacts?: Record<string, HtmlArtifact> };
    const artifacts = data.artifacts ?? {};
    for (const c of data.canvases) { const a = artifacts[c.id]; if (a) shaOf.set(a, c.sha256); }
    confirm(data.canvases.map((c) => c.sha256));
    return { id: data.chat.id, title: data.chat.title, messages: data.messages, artifacts, createdAt: data.chat.createdAt, updatedAt: data.chat.updatedAt };
  } catch { return null; }
}
