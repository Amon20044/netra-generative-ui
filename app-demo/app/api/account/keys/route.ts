import { readJsonLimited } from '../../../lib/http';
import { authErrorResponse, createKey, listKeys, requireAccount, revokeKey } from '../../../lib/auth';
import { json } from '../../../lib/cloud-db';

export const dynamic = 'force-dynamic';

/** MCP connector keys and OAuth grants of the signed-in account. Keys are shown once, at creation. */
export async function GET(request: Request) {
  const auth = await requireAccount(request);
  if (auth instanceof Response) return auth;
  return json({ keys: await listKeys(auth.db, auth.account.id) });
}

export async function POST(request: Request) {
  const auth = await requireAccount(request);
  if (auth instanceof Response) return auth;
  if (auth.account.via !== 'session') return json({ error: 'Create keys from the account page.', code: 'session_required' }, 403);
  try {
    const body = await readJsonLimited(request, 4_000).catch(() => ({})) as { name?: unknown; scopes?: unknown };
    return json(await createKey(auth.db, auth.account.id, body?.name, body?.scopes), 201);
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAccount(request);
  if (auth instanceof Response) return auth;
  if (auth.account.via !== 'session') return json({ error: 'Revoke keys from the account page.', code: 'session_required' }, 403);
  const ok = await revokeKey(auth.db, auth.account.id, new URL(request.url).searchParams.get('id'));
  return json({ ok }, ok ? 200 : 404);
}
