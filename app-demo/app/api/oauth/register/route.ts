import { json, requireDb } from '../../../lib/cloud-db';
import { OAUTH_CORS, OAuthError, oauthErrorResponse, registerClient } from '../../../lib/oauth';
import { clientKey, getLimiter } from '../../../lib/rate-limit';

export const dynamic = 'force-dynamic';
export const OPTIONS = () => new Response(null, { status: 204, headers: OAUTH_CORS });

/** Dynamic client registration (RFC 7591) for MCP clients such as Claude, ChatGPT, Cursor and Codex. */
export async function POST(request: Request) {
  const db = await requireDb();
  if (db instanceof Response) return db;
  const { decision } = await (await getLimiter('auth')).consume(await clientKey(request, 'auth'));
  if (!decision.allowed) return oauthErrorResponse(new OAuthError('slow_down', 'Too many registrations from this network.', 429));
  try {
    const body = JSON.parse((await request.text()).slice(0, 8_000) || '{}') as Record<string, unknown>;
    return json(await registerClient(db, body), 201, OAUTH_CORS);
  } catch (error) {
    return oauthErrorResponse(error instanceof SyntaxError ? new OAuthError('invalid_client_metadata', 'Expected JSON.') : error);
  }
}
