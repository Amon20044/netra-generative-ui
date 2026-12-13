import { accountFromRequest } from '../../../lib/auth';
import { json, requireDb } from '../../../lib/cloud-db';
import { checkAuthorize, issueCode, OAuthError } from '../../../lib/oauth';

export const dynamic = 'force-dynamic';

const params = (url: URL) => Object.fromEntries(['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'scope', 'state', 'resource'].map((k) => [k, url.searchParams.get(k)]));

/** The consent page asks what is being requested before showing it. */
export async function GET(request: Request) {
  const db = await requireDb();
  if (db instanceof Response) return db;
  const url = new URL(request.url);
  try {
    const p = await checkAuthorize(db, url.origin, params(url));
    const account = await accountFromRequest(request);
    return json({ client: { name: p.clientName, redirectHost: new URL(p.redirectUri).host || p.redirectUri }, scopes: p.scopes, account: account ? { email: account.email } : null });
  } catch (error) {
    return json({ error: error instanceof OAuthError ? error.message : 'Invalid request.' }, 400);
  }
}

/** Consent given by a signed-in visitor (the session cookie, same origin): returns where to send the browser. */
export async function POST(request: Request) {
  const db = await requireDb();
  if (db instanceof Response) return db;
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return json({ error: 'Cross-site consent is not allowed.' }, 403);
  const account = await accountFromRequest(request);
  if (!account || account.via !== 'session') return json({ error: 'Sign in first.', code: 'auth_required' }, 401);
  try {
    const body = await request.json() as Record<string, string | null>;
    const p = await checkAuthorize(db, url.origin, body);
    if (body.decision !== 'allow') {
      const deny = new URL(p.redirectUri);
      deny.searchParams.set('error', 'access_denied');
      if (p.state) deny.searchParams.set('state', p.state);
      return json({ redirect: deny.toString() });
    }
    return json({ redirect: await issueCode(db, account.id, p, url.origin) });
  } catch (error) {
    return json({ error: error instanceof OAuthError ? error.message : 'Invalid request.' }, 400);
  }
}
