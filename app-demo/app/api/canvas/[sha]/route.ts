import { ownerFor } from '../../../lib/auth';
import { cloudBindings, json } from '../../../lib/cloud-db';
import { readCanvas } from '../../../lib/cloud-store';

export const dynamic = 'force-dynamic';

/** A stored canvas by content hash, for its owner. Content never changes for a hash, so the browser may cache it privately. */
export async function GET(request: Request, { params }: { params: Promise<{ sha: string }> }) {
  const { db, bucket } = await cloudBindings();
  if (!db || !bucket) return json({ error: 'Cloud storage is not configured on this server.', code: 'storage_unavailable' }, 503);
  const owner = await ownerFor(request);
  const body = owner ? await readCanvas(db, bucket, owner, (await params).sha) : null;
  if (!body) return json({ error: 'Unknown canvas.', code: 'not_found' }, 404);
  return new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=31536000, immutable', Vary: 'Cookie, X-Device-Id, Authorization' } });
}
