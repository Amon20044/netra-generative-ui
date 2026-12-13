import { requireDb } from '../../../lib/cloud-db';
import { OAUTH_CORS, readForm, revokeToken } from '../../../lib/oauth';

export const dynamic = 'force-dynamic';
export const OPTIONS = () => new Response(null, { status: 204, headers: OAUTH_CORS });

/** RFC 7009: always 200, whether or not the token existed. */
export async function POST(request: Request) {
  const db = await requireDb();
  if (db instanceof Response) return db;
  const form = await readForm(request);
  if (form.token) await revokeToken(db, form.token);
  return new Response(null, { status: 200, headers: OAUTH_CORS });
}
