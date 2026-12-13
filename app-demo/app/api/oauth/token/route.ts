import { json, requireDb } from '../../../lib/cloud-db';
import { exchangeToken, OAUTH_CORS, oauthErrorResponse, readForm } from '../../../lib/oauth';

export const dynamic = 'force-dynamic';
export const OPTIONS = () => new Response(null, { status: 204, headers: OAUTH_CORS });

export async function POST(request: Request) {
  const db = await requireDb();
  if (db instanceof Response) return db;
  try {
    return json(await exchangeToken(db, await readForm(request)), 200, { ...OAUTH_CORS, Pragma: 'no-cache' });
  } catch (error) {
    return oauthErrorResponse(error);
  }
}
