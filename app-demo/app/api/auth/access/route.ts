import { authErrorResponse, normalizeEmail, ownerFor, sessionCookie, signInWithPassword } from "../../../lib/auth";
import { hasPassword } from "../../../lib/password";
import { requireDb, json } from "../../../lib/cloud-db";
import { readJsonLimited, RequestError } from "../../../lib/http";
import { clientKey, getLimiter } from "../../../lib/rate-limit";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  if (request.headers.has("Origin") && request.headers.get("Origin") !== new URL(request.url).origin)
    return json({ error: "Use the sign-in page." }, 403);
  const limiter = await getLimiter("auth");
  const { decision } = await limiter.consume(await clientKey(request, "auth"));
  if (!decision.allowed)
    return json({ error: "Too many attempts. Try again later.", retryAfter: decision.retryAfterSec }, 429);
  try {
    const data = (await readJsonLimited(request, 4000)) as { email?: unknown; password?: unknown };
    const email = normalizeEmail(data?.email);
    if (data.password === undefined) {
      const db = await requireDb();
      if (db instanceof Response) return db;
      return json({ method: (await hasPassword(db, email)) ? "password" : "code" });
    }
    const { account, token } = await signInWithPassword(email, data.password, await ownerFor(request, null));
    return json(
      { account: { id: account.id, email: account.email, plan: account.plan, createdAt: account.createdAt } },
      200,
      { "Set-Cookie": sessionCookie(token, request) },
    );
  } catch (err) {
    if (err instanceof RequestError) return json({ error: err.message }, err.status);
    return authErrorResponse(err);
  }
}
