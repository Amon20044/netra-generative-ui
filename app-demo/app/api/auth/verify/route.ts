import { readJsonLimited, RequestError } from '../../../lib/http';
import { authErrorResponse, ownerFor, sessionCookie, verifyEmailCode } from '../../../lib/auth';
import { json } from '../../../lib/cloud-db';
import { clientKey, getLimiter } from '../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

/** Step 2: check the code. The first verified code creates the account; chats saved on this device move to it. */
export async function POST(request: Request) {
  if (request.headers.has('Origin') && request.headers.get('Origin') !== new URL(request.url).origin) return json({error:'Use the sign-in page.'},403);
  const limiter = await getLimiter('auth');
  const { decision } = await limiter.consume(await clientKey(request, 'auth'));
  if (!decision.allowed) return json({ error: 'Too many attempts from this network. Try again later.', code: 'rate_limited', retryAfter: decision.retryAfterSec }, 429);
  try {
    const body = await readJsonLimited(request, 4_000) as { email?: unknown; code?: unknown; password?:unknown; discovery?:unknown };
    const device = await ownerFor(request, null);
    const { account, token, firstTime } = await verifyEmailCode(body?.email, body?.code, device, body?.password, body?.discovery);
    return json({ account: { id: account.id, email: account.email, plan: account.plan, createdAt: account.createdAt }, firstTime }, 200, { 'Set-Cookie': sessionCookie(token, request) });
  } catch (error) {
    if (error instanceof RequestError) return json({ error: error.message, code: 'invalid_request' }, error.status);
    return authErrorResponse(error);
  }
}
