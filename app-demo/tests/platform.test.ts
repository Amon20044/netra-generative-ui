import test from 'node:test';
import assert from 'node:assert/strict';
import { generateText } from 'ai';
import { consumeHit, peekHits, refundHit } from '../app/lib/rate-limit-core.ts';
import { MemoryLimiter, normalizeIp, clientIp, clientKey, rateLimitHeaders } from '../app/lib/rate-limit.ts';
import { issueToken, tokenValid, passwordMatches, constantTimeEqual, TOKEN_TTL_MS } from '../app/lib/unlock.ts';
import { POST as unlock } from '../app/api/unlock/route.ts';
import { withRetry, parseRetryAfterMs, backoffMs, isRetryableStatus } from '../app/lib/resilient-fetch.ts';
import { languageModel, providerOptionsFor, DEFAULT_MODEL, DEFAULT_PROVIDER } from '../app/lib/providers.ts';
import { resolveAccess, sharedStatus, formatWait, type Access } from '../app/lib/access.ts';

const MIN = 60_000;

test('sliding window allows exactly `limit` hits, then reports when a slot frees', () => {
  let hits: number[] = [];
  for (let i = 0; i < 5; i++) {
    const r = consumeHit(hits, 1000 + i, 5, 5 * MIN);
    assert.equal(r.decision.allowed, true);
    assert.equal(r.decision.remaining, 4 - i);
    hits = r.hits;
  }
  const denied = consumeHit(hits, 1010, 5, 5 * MIN);
  assert.equal(denied.decision.allowed, false);
  assert.equal(denied.ticket, null);
  assert.equal(denied.decision.resetAt, 1000 + 5 * MIN);
  assert.equal(denied.decision.retryAfterSec, 300);
  // One tick before the reported reset there is still no slot; at the reset exactly one is back.
  assert.equal(consumeHit(denied.hits, 1000 + 5 * MIN - 1, 5, 5 * MIN).decision.allowed, false);
  const later = consumeHit(denied.hits, 1000 + 5 * MIN, 5, 5 * MIN);
  assert.equal(later.decision.allowed, true);
  assert.equal(later.decision.remaining, 0);
});

test('same-millisecond hits get unique tickets and refunds remove exactly one', () => {
  const a = consumeHit([], 5000, 5, MIN);
  const b = consumeHit(a.hits, 5000, 5, MIN);
  assert.notEqual(a.ticket, b.ticket);
  const refunded = refundHit(b.hits, b.ticket!);
  assert.equal(refunded.length, 1);
  assert.deepEqual(refundHit(refunded, 123), refunded);
  assert.equal(peekHits(refunded, 5001, 5, MIN).remaining, 4);
});

test('MemoryLimiter isolates clients, expires the window, and refunds', async () => {
  let now = 1_000_000;
  const limiter = new MemoryLimiter(2, 5 * MIN, () => now);
  assert.equal((await limiter.consume('a')).decision.allowed, true);
  const second = await limiter.consume('a');
  assert.equal(second.decision.allowed, true);
  assert.equal((await limiter.consume('a')).decision.allowed, false);
  assert.equal((await limiter.consume('b')).decision.allowed, true);
  await limiter.refund('a', second.ticket!);
  assert.equal((await limiter.peek('a')).remaining, 1);
  now += 5 * MIN + 1;
  assert.equal((await limiter.peek('a')).remaining, 2);
});

test('IP handling: IPv6 collapses to /64, mapped IPv4 unwraps, CF header wins over spoofable ones', async () => {
  assert.equal(normalizeIp('203.0.113.7'), '203.0.113.7');
  assert.equal(normalizeIp('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(normalizeIp('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), normalizeIp('2001:0db8:0001:0002:1111:2222:3333:4444'));
  assert.notEqual(normalizeIp('2001:db8:1:2::1'), normalizeIp('2001:db8:1:3::1'));
  assert.equal(normalizeIp('2001:db8::1'), normalizeIp('2001:db8:0:0::99'));
  const req = (h: Record<string, string>) => new Request('https://x.test', { headers: h });
  assert.equal(clientIp(req({ 'cf-connecting-ip': '198.51.100.9', 'x-forwarded-for': '1.1.1.1' })), '198.51.100.9');
  assert.equal(clientIp(req({})), 'local');
  // The two scopes never share a bucket, and keys never contain the raw address.
  const free = await clientKey(req({ 'cf-connecting-ip': '198.51.100.9' }));
  assert.notEqual(free, await clientKey(req({ 'cf-connecting-ip': '198.51.100.9' }), 'unlock'));
  assert.match(free, /^[0-9a-f]{32}$/);
  const headers = rateLimitHeaders({ allowed: false, limit: 5, remaining: 0, resetAt: 90_000, retryAfterSec: 30 });
  assert.equal(headers['Retry-After'], '30');
  assert.equal(headers['X-RateLimit-Reset'], '90');
});

test('retry: transient statuses retry with Retry-After, success returns, bodies are not leaked', async () => {
  const delays: number[] = [];
  let calls = 0;
  const base: typeof fetch = async () => {
    calls++;
    if (calls === 1) return new Response('busy', { status: 503, headers: { 'retry-after': '2' } });
    if (calls === 2) return new Response('slow down', { status: 429 });
    return new Response('ok');
  };
  const f = withRetry({ fetch: base, sleep: async (ms) => { delays.push(ms); }, random: () => 1 });
  const res = await f('https://x.test', { method: 'POST', body: '{}' });
  assert.equal(await res.text(), 'ok');
  assert.equal(calls, 3);
  assert.equal(delays[0], 2000); // Retry-After wins
  assert.equal(delays[1], 800);  // second retry: exponential base*2^1, full jitter at random=1
});

test('retry: gives up after the budget with the real status, never retries 4xx, skips streams, stops on abort, bails on long Retry-After', async () => {
  let calls = 0;
  const always503: typeof fetch = async () => { calls++; return new Response('down', { status: 503 }); };
  const noSleep = async () => {};
  const res = await withRetry({ fetch: always503, sleep: noSleep, retries: 2 })('https://x.test', { body: '{}' });
  assert.equal(res.status, 503); assert.equal(calls, 3);

  calls = 0;
  const bad: typeof fetch = async () => { calls++; return new Response('no', { status: 400 }); };
  assert.equal((await withRetry({ fetch: bad, sleep: noSleep })('https://x.test', { body: '{}' })).status, 400);
  assert.equal(calls, 1);

  calls = 0;
  const stream = new ReadableStream({ start(c) { c.close(); } });
  await withRetry({ fetch: always503, sleep: noSleep })('https://x.test', { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
  assert.equal(calls, 1, 'a one-shot stream body cannot be replayed');

  calls = 0;
  const longWait: typeof fetch = async () => { calls++; return new Response('later', { status: 429, headers: { 'retry-after': '120' } }); };
  assert.equal((await withRetry({ fetch: longWait, sleep: noSleep })('https://x.test', { body: '{}' })).status, 429);
  assert.equal(calls, 1);

  const controller = new AbortController();
  calls = 0;
  const net: typeof fetch = async () => { calls++; controller.abort(); throw new TypeError('network'); };
  await assert.rejects(() => withRetry({ fetch: net, sleep: noSleep })('https://x.test', { body: '{}', signal: controller.signal }));
  assert.equal(calls, 1);

  calls = 0;
  const flaky: typeof fetch = async () => { calls++; if (calls < 2) throw new TypeError('network'); return new Response('ok'); };
  assert.equal(await (await withRetry({ fetch: flaky, sleep: noSleep })('https://x.test', { body: '{}' })).text(), 'ok');
});

test('retry helpers', () => {
  assert.equal(parseRetryAfterMs('3'), 3000);
  assert.equal(parseRetryAfterMs(new Date(10_000).toUTCString(), 4_000), 6000);
  assert.equal(parseRetryAfterMs('garbage'), null);
  assert.equal(parseRetryAfterMs(null), null);
  assert.equal(backoffMs(10, 400, 4000, () => 1), 4000);
  assert.equal(backoffMs(0, 400, 4000, () => 0), 0);
  for (const s of [408, 409, 425, 429, 500, 502, 503, 504]) assert.equal(isRetryableStatus(s), true);
  for (const s of [200, 400, 401, 403, 404, 422]) assert.equal(isRetryableStatus(s), false);
});

test('default is DeepSeek V4.1 Flash on OpenCode Go Chat Completions with identity headers and no thinking', async t => {
  assert.equal(DEFAULT_PROVIDER, 'opencode-go');
  assert.equal(DEFAULT_MODEL, 'deepseek-v4.1-flash');
  let seen: { url: string; headers: Headers; body: Record<string, unknown> } | undefined;
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
    seen = { url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) };
    return Response.json({ id: 'x', object: 'chat.completion', created: 1, model: DEFAULT_MODEL, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'OK' } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
  });
  const result = await generateText({ model: languageModel('opencode-go', 'unit-key', DEFAULT_MODEL, 'sess-1'), providerOptions: providerOptionsFor('opencode-go', DEFAULT_MODEL), prompt: 'hi', maxRetries: 0 });
  assert.equal(result.text, 'OK');
  assert.equal(seen!.url, 'https://opencode.ai/zen/go/v1/chat/completions');
  assert.equal(seen!.headers.get('authorization'), 'Bearer unit-key');
  assert.equal(seen!.headers.get('x-opencode-session'), 'sess-1');
  assert.match(seen!.headers.get('user-agent') ?? '', /netra-ui-builder/);
  assert.equal(seen!.body.model, DEFAULT_MODEL);
  assert.equal(seen!.body.reasoning_effort, 'none');
  assert.equal(providerOptionsFor('openai', 'gpt-4o'), undefined);
  assert.equal(providerOptionsFor('opencode-go', 'gemini-4-argon'), undefined);
});

test('a transient 503 from the provider is retried transparently through the SDK', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls === 1) return new Response('{"error":"busy"}', { status: 503, headers: { 'retry-after': '0' } });
    return Response.json({ id: 'x', object: 'chat.completion', created: 1, model: 'm', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'recovered' } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
  });
  const result = await generateText({ model: languageModel('opencode-go', 'k', DEFAULT_MODEL, 's'), prompt: 'hi', maxRetries: 0 });
  assert.equal(result.text, 'recovered');
  assert.equal(calls, 2);
});

test('input validation: key required, model id shape, unknown provider', () => {
  assert.throws(() => languageModel('opencode-go', '  ', DEFAULT_MODEL, 's'), /API key/);
  assert.throws(() => languageModel('opencode-go', 'k', 'bad model!', 's'), /valid model/);
  assert.throws(() => languageModel('nope', 'k', 'm', 's'), /Unsupported/);
});

const request = (headers: Record<string, string> = {}) => new Request('https://netra.test/api/chat', { method: 'POST', headers: { 'cf-connecting-ip': '198.51.100.20', ...headers } });
function withEnv(values: Record<string, string | undefined>, fn: () => Promise<void>) {
  return async () => {
    const before = Object.fromEntries(Object.keys(values).map(k => [k, process.env[k]]));
    const apply = (k: string, v: string | undefined) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
    for (const [k, v] of Object.entries(values)) apply(k, v);
    try { await fn(); } finally { for (const [k, v] of Object.entries(before)) apply(k, v); }
  };
}

test('shared access: no setup needed, model pinned, 5 per 5 minutes per IP, then a helpful 429', withEnv({ OPENCODE_API_KEY: 'shared-secret', RATE_LIMIT_MAX: '5', RATE_LIMIT_WINDOW_SEC: '301', DEFAULT_MODEL: undefined }, async () => {
  const status = await sharedStatus();
  assert.deepEqual({ enabled: status.enabled, model: status.model, limit: status.limit, windowSec: status.windowSec }, { enabled: true, model: 'deepseek-v4.1-flash', limit: 5, windowSec: 301 });
  const accesses: Access[] = [];
  for (let i = 0; i < 5; i++) {
    // A visitor trying to pick a pricier model is ignored.
    const a = await resolveAccess(request({ 'X-Model-Id': 'deepseek-v4-pro' }));
    assert.ok(!(a instanceof Response), `request ${i + 1} should pass`);
    assert.equal((a as Access).shared, true);
    assert.equal((a as Access).modelId, 'deepseek-v4.1-flash');
    assert.equal((a as Access).apiKey, 'shared-secret');
    assert.equal((a as Access).rate!.remaining, 4 - i);
    accesses.push(a as Access);
  }
  const denied = await resolveAccess(request());
  assert.ok(denied instanceof Response);
  assert.equal(denied.status, 429);
  const body = await denied.json() as Record<string, unknown>;
  assert.equal(body.code, 'rate_limited');
  assert.match(String(body.error), /5 free generations.*own API key/);
  assert.ok(Number(body.retryAfter) > 0 && Number(body.retryAfter) <= 301);
  assert.equal(denied.headers.get('Retry-After'), String(body.retryAfter));
  // A different client is unaffected.
  const other = await resolveAccess(new Request('https://netra.test', { headers: { 'cf-connecting-ip': '198.51.100.21' } }));
  assert.ok(!(other instanceof Response));
  // Reconcile: releasing a failed turn frees its slot, exactly once.
  await accesses[0].release(); await accesses[0].release();
  const again = await resolveAccess(request());
  assert.ok(!(again instanceof Response));
  assert.ok((await resolveAccess(request())) instanceof Response);
}));

test('own key: never limited, never touches the shared key, keeps their model', withEnv({ OPENCODE_API_KEY: 'shared-secret', RATE_LIMIT_MAX: '1', RATE_LIMIT_WINDOW_SEC: '302' }, async () => {
  for (let i = 0; i < 4; i++) {
    const a = await resolveAccess(request({ 'X-Api-Key': 'their-key', 'X-Provider': 'openai', 'X-Model-Id': 'gpt-4o' })) as Access;
    assert.equal(a.shared, false); assert.equal(a.apiKey, 'their-key'); assert.equal(a.modelId, 'gpt-4o'); assert.equal(a.provider, 'openai');
  }
}));

test('no shared key configured: a keyless visitor is asked for a key (401), not rate limited', withEnv({ OPENCODE_API_KEY: undefined }, async () => {
  assert.equal((await sharedStatus()).enabled, false);
  const res = await resolveAccess(request());
  assert.ok(res instanceof Response);
  assert.equal(res.status, 401);
  assert.equal(((await res.json()) as { code: string }).code, 'key_required');
}));

test('keyless visitors cannot use the shared key through another provider name', withEnv({ OPENCODE_API_KEY: 'shared-secret' }, async () => {
  const res = await resolveAccess(request({ 'X-Provider': 'anthropic' }));
  assert.ok(res instanceof Response);
  assert.equal(res.status, 401);
}));

test('provider session ids are hashed and header-safe', withEnv({ OPENCODE_API_KEY: 'shared-secret', RATE_LIMIT_MAX: '50', RATE_LIMIT_WINDOW_SEC: '303' }, async () => {
  const a = await resolveAccess(request({ 'X-Session-Id': 'my-private-uuid' })) as Access;
  assert.match(a.sessionId, /^[0-9a-f]{32}$/);
  assert.equal(a.sessionId, ((await resolveAccess(request({ 'X-Session-Id': 'my-private-uuid' }))) as Access).sessionId);
  assert.equal(formatWait(45), '45 seconds'); assert.equal(formatWait(1), '1 second'); assert.equal(formatWait(300), '5 minutes'); 
}));

const SECRET = 'unit-test-password!';
const post = (password: unknown, ip: string) => unlock(new Request('https://netra.test/api/unlock', { method: 'POST', headers: { 'cf-connecting-ip': ip, 'content-type': 'application/json' }, body: JSON.stringify({ password }) }));

test('unlock tokens: signed, expiring, revoked by changing the password, tamper-proof', async () => {
  const now = 1_000_000;
  const { token, expiresAt } = await issueToken(SECRET, now);
  assert.equal(expiresAt, now + TOKEN_TTL_MS);
  assert.ok(!token.includes(SECRET), 'the password is never inside the token');
  assert.equal(await tokenValid(token, SECRET, now + 1000), true);
  assert.equal(await tokenValid(token, SECRET, expiresAt), false, 'expired');
  assert.equal(await tokenValid(token, 'a-different-password', now + 1000), false, 'rotating the secret revokes tokens');
  const [v, , sig] = token.split('.');
  assert.equal(await tokenValid(`${v}.${expiresAt + 1}.${sig}`, SECRET, now + 1000), false, 'cannot extend the expiry');
  assert.equal(await tokenValid(`${v}.${expiresAt}.${sig.slice(0, -1)}0`, SECRET, now + 1000), false);
  for (const junk of ['', 'v1', 'v1.1.2.3', 'v2.9999999999999.abc', 'x'.repeat(500), null, undefined]) assert.equal(await tokenValid(junk as string, SECRET, now), false);
  assert.equal(await tokenValid(token, '', now + 1000), false, 'no secret configured means nothing is valid');
});

test('password check is exact and length-blind', async () => {
  assert.equal(await passwordMatches(SECRET, SECRET), true);
  for (const bad of ['', 'unit-test-password', 'unit-test-password!!', SECRET.toUpperCase(), 'x'.repeat(500)]) assert.equal(await passwordMatches(bad, SECRET), false);
  assert.equal(await passwordMatches(SECRET, ''), false, 'an unset secret never matches, even an empty guess');
  assert.equal(await passwordMatches('', ''), false);
  assert.equal(constantTimeEqual('abc', 'abc'), true); assert.equal(constantTimeEqual('abc', 'abd'), false); assert.equal(constantTimeEqual('abc', 'abcd'), false);
});

test('/api/unlock: wrong password is 401, right one returns a working token, 5 wrong guesses lock the client out', withEnv({ UNLIMITED_PASSWORD: SECRET }, async () => {
  const wrong = await post('nope', '198.51.100.40');
  assert.equal(wrong.status, 401);
  const wrongBody = await wrong.json() as Record<string, unknown>;
  assert.equal(wrongBody.code, 'incorrect'); assert.equal(wrongBody.attemptsLeft, 4);
  assert.equal(JSON.stringify(wrongBody).includes(SECRET), false);

  const ok = await post(SECRET, '198.51.100.40');
  assert.equal(ok.status, 200);
  const okBody = await ok.json() as { success: boolean; token: string; expiresAt: number };
  assert.equal(okBody.success, true);
  assert.equal(await tokenValid(okBody.token, SECRET), true);
  assert.equal(JSON.stringify(okBody).includes(SECRET), false);
  assert.equal(ok.headers.get('cache-control'), 'no-store');

  // A correct password was refunded, so only the 1 wrong guess is on the books: 4 more are allowed.
  for (let i = 0; i < 4; i++) assert.equal((await post(`guess-${i}`, '198.51.100.40')).status, 401);
  const locked = await post(SECRET, '198.51.100.40');
  assert.equal(locked.status, 429, 'even the right password is refused while locked out');
  assert.equal(((await locked.json()) as { code: string }).code, 'locked');
  // Someone else is unaffected.
  assert.equal((await post(SECRET, '198.51.100.41')).status, 200);
  // Junk bodies are just wrong guesses.
  assert.equal((await unlock(new Request('https://netra.test/api/unlock', { method: 'POST', headers: { 'cf-connecting-ip': '198.51.100.42' }, body: 'not json' }))).status, 401);
  assert.equal((await post(12345, '198.51.100.43')).status, 401);
}));

test('/api/unlock is off (404) until a password secret exists', withEnv({ UNLIMITED_PASSWORD: undefined }, async () => {
  assert.equal((await post('anything', '198.51.100.50')).status, 404);
}));

test('a valid token skips the free limit and may pick an OpenCode Go model; an invalid one gets no special treatment', withEnv({ OPENCODE_API_KEY: 'shared-secret', UNLIMITED_PASSWORD: SECRET, RATE_LIMIT_MAX: '1', RATE_LIMIT_WINDOW_SEC: '305' }, async () => {
  const { token } = await issueToken(SECRET);
  for (let i = 0; i < 6; i++) {
    const a = await resolveAccess(request({ 'X-Unlimited-Token': token })) as Access;
    assert.ok(!(a instanceof Response));
    assert.equal(a.unlimited, true); assert.equal(a.shared, true); assert.equal(a.apiKey, 'shared-secret'); assert.equal(a.rate, undefined);
    assert.equal(a.modelId, 'deepseek-v4.1-flash');
  }
  const pick = await resolveAccess(request({ 'X-Unlimited-Token': token, 'X-Model-Id': 'deepseek-v4-pro' })) as Access;
  assert.equal(pick.modelId, 'deepseek-v4-pro');
  const otherProvider = await resolveAccess(request({ 'X-Unlimited-Token': token, 'X-Provider': 'anthropic' }));
  assert.ok(otherProvider instanceof Response, 'the token never lends the shared key to another provider');
  // Unlimited calls never used up the ordinary allowance: the free tier is still intact for this IP.
  const free = await resolveAccess(request()) as Access;
  assert.equal(free.unlimited, undefined); assert.equal(free.rate!.remaining, 0);
  assert.ok((await resolveAccess(request())) instanceof Response, 'without the token the limit applies as usual');
  const forged = await resolveAccess(request({ 'X-Unlimited-Token': 'v1.99999999999999.deadbeef' }));
  assert.ok(forged instanceof Response && forged.status === 429);
}));

test('a token is worthless when no password secret is configured', withEnv({ OPENCODE_API_KEY: 'shared-secret', UNLIMITED_PASSWORD: undefined, RATE_LIMIT_MAX: '1', RATE_LIMIT_WINDOW_SEC: '306' }, async () => {
  const { token } = await issueToken(SECRET);
  assert.ok(!((await resolveAccess(request({ 'X-Unlimited-Token': token }))) instanceof Response)); // first call uses the 1 free slot
  assert.ok((await resolveAccess(request({ 'X-Unlimited-Token': token }))) instanceof Response, 'second call is limited: token ignored');
}));
