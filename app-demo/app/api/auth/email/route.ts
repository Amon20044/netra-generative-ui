import { readJsonLimited, RequestError } from '../../../lib/http';
import { authErrorResponse, startEmailSignIn } from '../../../lib/auth';
import { json } from '../../../lib/cloud-db';
import { clientKey, getLimiter } from '../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

/** Step 1 of sign-in: email a six-digit code. The same answer for new and existing addresses. */
export async function POST(request: Request) {
  const limiter = await getLimiter('auth');
  const { decision } = await limiter.consume(await clientKey(request, 'auth'));
  if (!decision.allowed) return json({ error: 'Too many attempts from this network. Try again later.', code: 'rate_limited', retryAfter: decision.retryAfterSec }, 429);
  try {
    const body = await readJsonLimited(request, 4_000) as { email?: unknown };
    const url = new URL(request.url);
    // The explicit development command uses a simulated mailbox only on loopback and reserved test domains.
    const local = process.env.NODE_ENV === "development" && process.env.NETRA_DEV_OTP === "1"
      && ["localhost","127.0.0.1","[::1]"].includes(url.hostname) && typeof body?.email==="string" && /\.test$/i.test(body.email);
    return json(await startEmailSignIn(body?.email,url.origin,local?null:undefined));
  } catch (error) {
    if (error instanceof RequestError) return json({ error: error.message, code: 'invalid_request' }, error.status);
    return authErrorResponse(error);
  }
}
