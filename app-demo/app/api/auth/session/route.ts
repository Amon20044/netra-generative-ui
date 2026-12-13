import { accountFromRequest, clearedSessionCookie, signOut, track, usageToday } from '../../../lib/auth';
import { cloudBindings, json } from '../../../lib/cloud-db';
import { localGuestChat } from '../../../lib/local-chat';

export const dynamic = 'force-dynamic';

/** Who is signed in, with today's usage. `{ account: null }` when nobody is. */
export async function GET(request: Request) {
  const { db, email } = await cloudBindings();
  const account = db ? await accountFromRequest(request) : null;
  const features = { accounts: Boolean(db), email: Boolean(email) || (process.env.NODE_ENV !== 'production' && process.env.NETRA_DEV_OTP === '1'), cloud: Boolean(db) };
  if (!account || !db) return json({ account: null, features: { ...features, localChat: localGuestChat(request) } });
  return json({ account: { id: account.id, email: account.email, plan: account.plan, createdAt: account.createdAt }, usage: await usageToday(db, account.id), features });
}

export async function DELETE(request: Request) {
  const account = await accountFromRequest(request);
  await signOut(request);
  if (account) await track(`acct:${account.id}`, 'auth.signout', {});
  return json({ ok: true }, 200, { 'Set-Cookie': clearedSessionCookie(request) });
}
