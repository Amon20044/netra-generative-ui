import { ownerFor } from '../../lib/auth';
import { json, requireDb } from '../../lib/cloud-db';
import { listChats, CLOUD_LIMITS } from '../../lib/cloud-store';

export const dynamic = 'force-dynamic';

/** The caller's chats in the cloud (account when signed in, else this browser's device id). */
export async function GET(request: Request) {
  const db = await requireDb();
  if (db instanceof Response) return db;
  const owner = await ownerFor(request);
  if (!owner) return json({ error: 'Send X-Device-Id or sign in.', code: 'owner_required' }, 401);
  return json({ chats: await listChats(db, owner, CLOUD_LIMITS.chats) });
}
