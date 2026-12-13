/**
 * Server-side persistence. A chat is one D1 row plus its messages in a few page rows (D1 rows stay far below 2 MB and a save is one
 * atomic batch). A canvas (3D scene or generative UI page) is stored once in R2 under the SHA-256 of its exact bytes and referenced by
 * pointer rows, with version history. A pointer-only save is accepted only for content the owner already holds, so a hash alone never
 * grants access to someone else's canvas. Unreferenced content is deleted from R2.
 */
import { canvasForEditing, SHA256_RE, sha256Hex } from './canvas-codec';
import { now, type D1Like, type D1Statement, type R2Like } from './cloud-db';

export const CLOUD_LIMITS = {
  canvasBytes: 6_000_000,
  chatBytes: 6_000_000,
  pageBytes: 900_000,
  messageBytes: 1_800_000,
  messages: 4000,
  canvasesPerChat: 600,
  chats: 500,
  versions: 30,
  refs: 24,
  requestBytes: 48_000_000,
} as const;

export class CloudError extends Error {
  constructor(message: string, public status = 400, public code = 'invalid_request', public extra: Record<string, unknown> = {}) { super(message); }
}

export const CHAT_ID_RE = /^[A-Za-z0-9_-]{6,80}$/;
const CANVAS_ID_RE = /^[A-Za-z0-9_.:-]{1,120}$/;
const objectKey = (sha: string) => `canvases/${sha}`;
const bytesOf = (text: string) => new TextEncoder().encode(text).length;

export interface ChatSummary { id: string; title: string; createdAt: number; updatedAt: number; messageCount: number; bytes: number; canvases: number }
export interface CanvasPointer { id: string; kind: string; title: string; sha256: string; bytes: number; version: number; updatedAt: number }
export interface CanvasInput { id: string; sha256: string; kind?: string; title?: string; body?: string }
export interface ChatInput { title?: unknown; createdAt?: unknown; messages?: unknown; canvases?: unknown; complete?: unknown }

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Statements binding at most ~99 values each (D1's per-statement limit is 100). */
function multiInsert(db: D1Like, head: string, columns: number, rows: unknown[][], tail = ''): D1Statement[] {
  const per = Math.max(1, Math.floor(99 / columns));
  return chunk(rows, per).map((group) => db.prepare(`${head} VALUES ${group.map(() => `(${new Array(columns).fill('?').join(', ')})`).join(', ')}${tail}`).bind(...group.flat()));
}

export async function listChats(db: D1Like, owner: string, limit = 200): Promise<ChatSummary[]> {
  const { results = [] } = await db.prepare('SELECT c.id, c.title, c.created_at, c.updated_at, c.message_count, c.bytes, (SELECT COUNT(*) FROM canvases v WHERE v.chat_id = c.id) AS canvases FROM chats c WHERE c.owner = ? ORDER BY c.updated_at DESC LIMIT ?')
    .bind(owner, Math.min(Math.max(1, limit), CLOUD_LIMITS.chats)).all<{ id: string; title: string; created_at: number; updated_at: number; message_count: number; bytes: number; canvases: number }>();
  return results.map((r) => ({ id: r.id, title: r.title, createdAt: r.created_at, updatedAt: r.updated_at, messageCount: r.message_count, bytes: r.bytes, canvases: r.canvases }));
}

async function ownedChat(db: D1Like, owner: string, id: string) {
  if (!CHAT_ID_RE.test(id)) throw new CloudError('Unknown chat.', 404, 'not_found');
  const row = await db.prepare('SELECT id, owner, title, created_at, updated_at, message_count, bytes, pages FROM chats WHERE id = ?').bind(id)
    .first<{ id: string; owner: string; title: string; created_at: number; updated_at: number; message_count: number; bytes: number; pages: number }>();
  if (row && row.owner !== owner) throw new CloudError('Unknown chat.', 404, 'not_found');
  return row;
}

async function pointersOf(db: D1Like, chatId: string): Promise<CanvasPointer[]> {
  const { results = [] } = await db.prepare('SELECT id, kind, title, sha256, bytes, version, updated_at FROM canvases WHERE chat_id = ? ORDER BY updated_at').bind(chatId)
    .all<{ id: string; kind: string; title: string; sha256: string; bytes: number; version: number; updated_at: number }>();
  return results.map((r) => ({ id: r.id, kind: r.kind, title: r.title, sha256: r.sha256, bytes: r.bytes, version: r.version, updatedAt: r.updated_at }));
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]!); }
  }));
  return out;
}

export async function loadChat(db: D1Like, bucket: R2Like | null, owner: string, id: string, options: { bodies?: boolean } = {}) {
  const chat = await ownedChat(db, owner, id);
  if (!chat) throw new CloudError('Unknown chat.', 404, 'not_found');
  const { results: pages = [] } = await db.prepare('SELECT body FROM chat_pages WHERE chat_id = ? ORDER BY page').bind(id).all<{ body: string }>();
  const messages = pages.flatMap((p) => JSON.parse(p.body) as unknown[]);
  const canvases = await pointersOf(db, id);
  let artifacts: Record<string, unknown> | undefined;
  if (options.bodies && bucket) {
    const loaded = await mapLimit(canvases, 8, async (c) => {
      const obj = await bucket.get(objectKey(c.sha256));
      if (!obj) return null;
      try { return [c.id, JSON.parse(await obj.text())] as const; } catch { return null; }
    });
    artifacts = Object.fromEntries(loaded.filter((x): x is readonly [string, unknown] => Boolean(x)));
  }
  return {
    chat: { id: chat.id, title: chat.title, createdAt: chat.created_at, updatedAt: chat.updated_at, messageCount: chat.message_count, bytes: chat.bytes },
    messages,
    canvases,
    ...(artifacts ? { artifacts } : {}),
  };
}

/** Which of these hashes the owner already references (current pointers or version history). */
async function ownedShas(db: D1Like, owner: string, shas: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (const group of chunk([...new Set(shas)], 45)) {
    const marks = group.map(() => '?').join(', ');
    const { results = [] } = await db.prepare(`SELECT sha256 FROM canvases WHERE owner = ? AND sha256 IN (${marks}) UNION SELECT v.sha256 FROM canvas_versions v JOIN chats c ON c.id = v.chat_id WHERE c.owner = ? AND v.sha256 IN (${marks})`)
      .bind(owner, ...group, owner, ...group).all<{ sha256: string }>();
    for (const r of results) found.add(r.sha256);
  }
  return found;
}

function readCanvases(raw: unknown): CanvasInput[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new CloudError('canvases must be a list.');
  if (raw.length > CLOUD_LIMITS.canvasesPerChat) throw new CloudError(`A chat keeps at most ${CLOUD_LIMITS.canvasesPerChat} canvases.`, 413, 'too_many_canvases');
  const seen = new Set<string>();
  return raw.map((c) => {
    const { id, sha256, kind, title, body } = (c ?? {}) as Record<string, unknown>;
    if (typeof id !== 'string' || !CANVAS_ID_RE.test(id) || seen.has(id)) throw new CloudError('Each canvas needs a unique id.');
    if (typeof sha256 !== 'string' || !SHA256_RE.test(sha256)) throw new CloudError('Each canvas needs a sha256.');
    if (body !== undefined && typeof body !== 'string') throw new CloudError('A canvas body is a string.');
    seen.add(id);
    return { id, sha256, kind: kind === 'scene' ? 'scene' : 'visual', title: typeof title === 'string' ? title.slice(0, 200) : '', ...(typeof body === 'string' ? { body } : {}) };
  });
}

function pagesOf(messages: unknown[]): string[] {
  const pages: string[] = [];
  let current: string[] = [];
  let size = 2;
  for (const m of messages) {
    const text = JSON.stringify(m);
    const n = bytesOf(text);
    if (n > CLOUD_LIMITS.messageBytes) throw new CloudError('One message is too large to store.', 413, 'message_too_large');
    if (current.length && size + n + 1 > CLOUD_LIMITS.pageBytes) { pages.push(`[${current.join(',')}]`); current = []; size = 2; }
    current.push(text);
    size += n + 1;
  }
  if (current.length) pages.push(`[${current.join(',')}]`);
  return pages;
}

export async function saveChat(db: D1Like, bucket: R2Like | null, owner: string, id: string, input: ChatInput) {
  if (!CHAT_ID_RE.test(id)) throw new CloudError('Invalid chat id.');
  const messages = input.messages ?? [];
  if (!Array.isArray(messages)) throw new CloudError('messages must be a list.');
  if (messages.length > CLOUD_LIMITS.messages) throw new CloudError(`A chat keeps at most ${CLOUD_LIMITS.messages} messages.`, 413, 'too_many_messages');
  const pages = pagesOf(messages);
  const chatBytes = pages.reduce((n, p) => n + bytesOf(p), 0);
  if (chatBytes > CLOUD_LIMITS.chatBytes) throw new CloudError('This chat is too large to store.', 413, 'chat_too_large');
  const canvases = readCanvases(input.canvases);
  if (canvases.length && !bucket) throw new CloudError('Canvas storage is not configured on this server.', 503, 'storage_unavailable');
  const title = (typeof input.title === 'string' ? input.title : '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200);

  const existing = await ownedChat(db, owner, id);
  if (!existing) {
    const count = await db.prepare('SELECT COUNT(*) AS n FROM chats WHERE owner = ?').bind(owner).first<{ n: number }>();
    if ((count?.n ?? 0) >= CLOUD_LIMITS.chats) throw new CloudError(`You can keep ${CLOUD_LIMITS.chats} chats in the cloud. Delete some first.`, 409, 'too_many_chats');
  }
  const before = existing ? await pointersOf(db, id) : [];
  const prior = new Map(before.map((p) => [p.id, p]));

  // Bodies are verified against their hash and written to R2 once; pointer-only entries must already belong to this owner.
  const pointerOnly = canvases.filter((c) => c.body === undefined && prior.get(c.id)?.sha256 !== c.sha256);
  const owned = pointerOnly.length ? await ownedShas(db, owner, pointerOnly.map((c) => c.sha256)) : new Set<string>();
  const missing = new Set<string>();
  const sizes = new Map<string, number>();
  for (const p of before) sizes.set(p.sha256, p.bytes);
  await mapLimit(canvases, 6, async (c) => {
    if (c.body !== undefined) {
      const n = bytesOf(c.body);
      if (n > CLOUD_LIMITS.canvasBytes) throw new CloudError(`Canvas ${c.id} is larger than ${CLOUD_LIMITS.canvasBytes / 1e6} MB.`, 413, 'canvas_too_large');
      if ((await sha256Hex(c.body)) !== c.sha256) throw new CloudError(`Canvas ${c.id} does not match its sha256.`, 400, 'hash_mismatch');
      sizes.set(c.sha256, n);
      if (!(await bucket!.head(objectKey(c.sha256)))) await bucket!.put(objectKey(c.sha256), c.body, { httpMetadata: { contentType: 'application/json' } });
    } else if (prior.get(c.id)?.sha256 !== c.sha256) {
      const head = owned.has(c.sha256) ? await bucket!.head(objectKey(c.sha256)) : null;
      if (!head) missing.add(c.sha256);
      else sizes.set(c.sha256, head.size);
    }
  });
  if (missing.size) throw new CloudError('Some canvases need their content.', 409, 'canvas_missing', { missing: [...missing] });

  const t = now();
  const statements: D1Statement[] = [
    db.prepare('INSERT INTO chats (id, owner, title, created_at, updated_at, message_count, bytes, pages) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET title = excluded.title, updated_at = excluded.updated_at, message_count = excluded.message_count, bytes = excluded.bytes, pages = excluded.pages')
      .bind(id, owner, title, existing?.created_at ?? (typeof input.createdAt === 'number' && input.createdAt > 0 && input.createdAt <= t ? Math.floor(input.createdAt) : t), t, messages.length, chatBytes, pages.length),
    db.prepare('DELETE FROM chat_pages WHERE chat_id = ?').bind(id),
    ...multiInsert(db, 'INSERT INTO chat_pages (chat_id, page, body)', 3, pages.map((body, page) => [id, page, body])),
  ];
  const changed = canvases.filter((c) => prior.get(c.id)?.sha256 !== c.sha256 || prior.get(c.id)?.title !== c.title);
  const rows = changed.map((c) => {
    const old = prior.get(c.id);
    const version = old ? (old.sha256 === c.sha256 ? old.version : old.version + 1) : 1;
    return { c, version, bytes: sizes.get(c.sha256) ?? 0, newVersion: !old || old.sha256 !== c.sha256 };
  });
  statements.push(...multiInsert(db, 'INSERT INTO canvases (chat_id, id, owner, kind, title, sha256, bytes, version, updated_at)', 9,
    rows.map(({ c, version, bytes }) => [id, c.id, owner, c.kind, c.title ?? '', c.sha256, bytes, version, t]),
    ' ON CONFLICT (chat_id, id) DO UPDATE SET owner = excluded.owner, kind = excluded.kind, title = excluded.title, sha256 = excluded.sha256, bytes = excluded.bytes, version = excluded.version, updated_at = excluded.updated_at'));
  statements.push(...multiInsert(db, 'INSERT OR REPLACE INTO canvas_versions (chat_id, id, version, sha256, bytes, created_at)', 6,
    rows.filter((r) => r.newVersion).map(({ c, version, bytes }) => [id, c.id, version, c.sha256, bytes, t])));
  const keep = new Set(canvases.map((c) => c.id));
  const removed = input.complete === true ? before.filter((p) => !keep.has(p.id)) : [];
  // Content that may lose its last reference in this save: every version of a removed canvas, and versions about to be pruned.
  const doomed: string[] = [];
  for (const group of chunk(removed.map((p) => p.id), 90)) {
    const { results = [] } = await db.prepare(`SELECT sha256 FROM canvas_versions WHERE chat_id = ? AND id IN (${group.map(() => '?').join(', ')})`).bind(id, ...group).all<{ sha256: string }>();
    doomed.push(...results.map((r) => r.sha256));
  }
  if (rows.some((r) => r.newVersion) && existing) {
    const { results = [] } = await db.prepare('SELECT sha256 FROM canvas_versions v WHERE chat_id = ? AND version <= (SELECT MAX(w.version) FROM canvas_versions w WHERE w.chat_id = v.chat_id AND w.id = v.id) + 1 - ?').bind(id, CLOUD_LIMITS.versions).all<{ sha256: string }>();
    doomed.push(...results.map((r) => r.sha256));
  }
  for (const group of chunk(removed.map((p) => p.id), 90)) {
    const marks = group.map(() => '?').join(', ');
    statements.push(db.prepare(`DELETE FROM canvases WHERE chat_id = ? AND id IN (${marks})`).bind(id, ...group));
    statements.push(db.prepare(`DELETE FROM canvas_versions WHERE chat_id = ? AND id IN (${marks})`).bind(id, ...group));
  }
  if (rows.some((r) => r.newVersion)) {
    statements.push(db.prepare('DELETE FROM canvas_versions WHERE chat_id = ? AND version <= (SELECT MAX(v.version) FROM canvas_versions v WHERE v.chat_id = canvas_versions.chat_id AND v.id = canvas_versions.id) - ?').bind(id, CLOUD_LIMITS.versions));
  }
  await db.batch(statements);

  const candidates = [...doomed, ...removed.map((p) => p.sha256), ...rows.filter((r) => r.newVersion).map((r) => prior.get(r.c.id)?.sha256).filter((s): s is string => Boolean(s))];
  const collected = await collectGarbage(db, bucket, candidates);
  return { chat: { id, title, updatedAt: t, messageCount: messages.length, bytes: chatBytes, pages: pages.length }, canvases: await pointersOf(db, id), stored: rows.filter((r) => r.newVersion).length, collected };
}

/** Deletes R2 objects that no pointer or version row references any more, for any owner. */
export async function collectGarbage(db: D1Like, bucket: R2Like | null, shas: string[]): Promise<number> {
  const unique = [...new Set(shas)].filter((s) => SHA256_RE.test(s));
  if (!bucket || !unique.length) return 0;
  const referenced = new Set<string>();
  for (const group of chunk(unique, 45)) {
    const marks = group.map(() => '?').join(', ');
    const { results = [] } = await db.prepare(`SELECT sha256 FROM canvases WHERE sha256 IN (${marks}) UNION SELECT sha256 FROM canvas_versions WHERE sha256 IN (${marks})`).bind(...group, ...group).all<{ sha256: string }>();
    for (const r of results) referenced.add(r.sha256);
  }
  const orphans = unique.filter((s) => !referenced.has(s));
  for (const group of chunk(orphans, 1000)) await bucket.delete(group.map(objectKey));
  return orphans.length;
}

export async function deleteChat(db: D1Like, bucket: R2Like | null, owner: string, id: string): Promise<boolean> {
  const chat = await ownedChat(db, owner, id);
  if (!chat) return false;
  const { results = [] } = await db.prepare('SELECT sha256 FROM canvases WHERE chat_id = ? UNION SELECT sha256 FROM canvas_versions WHERE chat_id = ?').bind(id, id).all<{ sha256: string }>();
  await db.batch([
    db.prepare('DELETE FROM chat_pages WHERE chat_id = ?').bind(id),
    db.prepare('DELETE FROM canvases WHERE chat_id = ?').bind(id),
    db.prepare('DELETE FROM canvas_versions WHERE chat_id = ?').bind(id),
    db.prepare('DELETE FROM chats WHERE id = ?').bind(id),
  ]);
  await collectGarbage(db, bucket, results.map((r) => r.sha256));
  return true;
}

/** A canvas body by hash, only for an owner who references it. */
export async function readCanvas(db: D1Like, bucket: R2Like | null, owner: string, sha: string): Promise<string | null> {
  if (!bucket || !SHA256_RE.test(sha)) return null;
  if (!(await ownedShas(db, owner, [sha])).has(sha)) return null;
  const obj = await bucket.get(objectKey(sha));
  return obj ? obj.text() : null;
}

/** Turns `{ canvasId: sha }` pointers from a chat request into the scenes and visual sources the route edits in place. */
export async function resolveCanvasRefs(db: D1Like, bucket: R2Like | null, owner: string, refs: Record<string, string>) {
  const scenes: Record<string, unknown> = {};
  const visualSources: Record<string, { title?: string; html: string }> = {};
  const entries = Object.entries(refs).slice(0, CLOUD_LIMITS.refs).filter(([id, sha]) => CANVAS_ID_RE.test(id) && typeof sha === 'string' && SHA256_RE.test(sha));
  const missing = Object.keys(refs).filter((id) => !entries.some(([k]) => k === id));
  if (!bucket) return { scenes, visualSources, missing: Object.keys(refs) };
  const owned = entries.length ? await ownedShas(db, owner, entries.map(([, sha]) => sha)) : new Set<string>();
  await mapLimit(entries, 8, async ([id, sha]) => {
    const obj = owned.has(sha) ? await bucket.get(objectKey(sha)) : null;
    const text = obj ? await obj.text() : null;
    const canvas = text && (await sha256Hex(text)) === sha ? canvasForEditing(text) : null;
    if (!canvas) { missing.push(id); return; }
    if (canvas.kind === 'scene') scenes[id] = canvas.data;
    else visualSources[id] = { ...(canvas.title ? { title: canvas.title } : {}), html: canvas.html! };
  });
  return { scenes, visualSources, missing };
}
