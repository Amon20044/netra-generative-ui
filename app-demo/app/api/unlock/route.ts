import { readJsonLimited } from '../../lib/http';
import { clientKey, getLimiter, rateLimitHeaders } from '../../lib/rate-limit';
import { issueToken, passwordMatches } from '../../lib/unlock';
import { envString } from '../../lib/server-env';

export const dynamic = 'force-dynamic';
const HEADERS = { 'Cache-Control': 'no-store' };

/** Trade the unlimited-access password for a signed 30-day token. Guesses are rate limited per client. */
export async function POST(request: Request) {
  const secret = await envString('UNLIMITED_PASSWORD');
  if (!secret) return Response.json({ error: 'Unlimited access is not set up.' }, { status: 404, headers: HEADERS });

  const limiter = await getLimiter('unlock');
  const key = await clientKey(request, 'unlock');
  const attempt = await limiter.consume(key);
  if (!attempt.decision.allowed) {
    return Response.json(
      { error: 'Too many attempts. Try again later.', code: 'locked', retryAfter: attempt.decision.retryAfterSec },
      { status: 429, headers: { ...HEADERS, ...rateLimitHeaders(attempt.decision) } },
    );
  }

  let password = '';
  try {
    const body = await readJsonLimited(request, 2000) as { password?: unknown };
    password = typeof body?.password === 'string' ? body.password : '';
  } catch { /* falls through to "incorrect" */ }

  if (!(await passwordMatches(password, secret))) {
    return Response.json({ error: 'Incorrect password.', code: 'incorrect', attemptsLeft: attempt.decision.remaining }, { status: 401, headers: HEADERS });
  }
  // A correct password does not count against the guess limit.
  if (attempt.ticket !== null) await limiter.refund(key, attempt.ticket).catch(() => undefined);
  return Response.json({ success: true, ...(await issueToken(secret)) }, { headers: HEADERS });
}
