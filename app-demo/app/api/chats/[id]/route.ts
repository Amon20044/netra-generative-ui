import { ownerFor, track } from '../../../lib/auth';
import { cloudBindings, json, requireDb } from '../../../lib/cloud-db';
import { CLOUD_LIMITS, CloudError, deleteChat, loadChat, saveChat, type ChatInput } from '../../../lib/cloud-store';
import { readJsonLimited, RequestError } from '../../../lib/http';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

function fail(error: unknown): Response {
  if (error instanceof CloudError) return json({ error: error.message, code: error.code, ...error.extra }, error.status);
  if (error instanceof RequestError) return json({ error: error.message, code: 'invalid_request' }, error.status);
  return json({ error: 'Storage failed. Try again.', code: 'server_error' }, 500);
}

async function context(request: Request) {
  const db = await requireDb();
  if (db instanceof Response) return db;
  const owner = await ownerFor(request);
  if (!owner) return json({ error: 'Send X-Device-Id or sign in.', code: 'owner_required' }, 401);
  return { db, owner, bucket: (await cloudBindings()).bucket };
}

/** One chat: messages and canvas pointers; `?bodies=1` also returns every canvas. */
export async function GET(request: Request, { params }: Params) {
  const ctx = await context(request);
  if (ctx instanceof Response) return ctx;
  try {
    return json(await loadChat(ctx.db, ctx.bucket, ctx.owner, (await params).id, { bodies: new URL(request.url).searchParams.get('bodies') === '1' }));
  } catch (error) { return fail(error); }
}

/** Save a chat. Canvases go by pointer; include `body` only for hashes the server has not confirmed (409 `canvas_missing` lists them). */
export async function PUT(request: Request, { params }: Params) {
  const ctx = await context(request);
  if (ctx instanceof Response) return ctx;
  try {
    const body = await readJsonLimited(request, CLOUD_LIMITS.requestBytes) as ChatInput;
    const saved = await saveChat(ctx.db, ctx.bucket, ctx.owner, (await params).id, body ?? {});
    if (saved.stored) await track(ctx.owner, 'canvas.saved', { count: saved.stored });
    return json(saved);
  } catch (error) { return fail(error); }
}

export async function DELETE(request: Request, { params }: Params) {
  const ctx = await context(request);
  if (ctx instanceof Response) return ctx;
  try {
    const ok = await deleteChat(ctx.db, ctx.bucket, ctx.owner, (await params).id);
    return json({ ok }, ok ? 200 : 404);
  } catch (error) { return fail(error); }
}
