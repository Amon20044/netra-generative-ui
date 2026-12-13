import test from 'node:test';
import assert from 'node:assert/strict';
import { FREE_MODELS, GO_MODELS, DEFAULT_SHARED_MODEL, canSeeImages, REVIEW_MODELS, reviewModelFor, findModel, tierOf, modelLabelFor, providerFor } from '../app/lib/models.ts';
import { prepareAttachments } from '../app/lib/attachments-server.ts';
import { requestHeaders, modelLabel, friendlyError, type SharedInfo } from '../app/lib/connection.ts';
import { GO_FALLBACK_MODELS, goLimitReset, languageModel, newMeter } from '../app/lib/providers.ts';
import { loopbackRequest } from '../app/lib/access.ts';
import { generateText } from 'ai';

const shared: SharedInfo = { enabled: true, provider: 'opencode-go', model: DEFAULT_SHARED_MODEL, limit: 5, windowSec: 300, remaining: 5, resetAt: null };

test('Go image capability follows the selected model on both billing paths', () => {
  const image = [{ kind: 'image', name: 'sample.png', dataUrl: 'data:image/png;base64,AQ==' }];
  for (const allowUnknown of [true, false]) {
    const options = { provider: 'opencode-go', allowUnknown };
    assert.equal(prepareAttachments(image, { vision: canSeeImages('deepseek-v4-pro', options) }).droppedImages, 1);
    assert.equal(prepareAttachments(image, { vision: canSeeImages('kimi-k3', options) }).images.length, 1);
  }
  assert.equal(canSeeImages('unprobed', { provider: 'opencode-go', allowUnknown: true }), true);
  assert.equal(canSeeImages('unprobed'), false);
  assert.equal(canSeeImages('deepseek-v4-pro', { provider: 'custom', allowUnknown: true }), true);
});

test('the default shared model is DeepSeek V4.1 Flash on the Go tier', () => {
  assert.equal(DEFAULT_SHARED_MODEL, 'deepseek-v4.1-flash');
  assert.equal(tierOf(DEFAULT_SHARED_MODEL), 'go');
  assert.equal(GO_MODELS[0].id, DEFAULT_SHARED_MODEL);
});

test('catalogue: unique ids per tier, free ids are the free models Go serves, nothing unverified', () => {
  for (const list of [GO_MODELS, FREE_MODELS]) assert.equal(new Set(list.map(m => m.id)).size, list.length);
  assert.ok(FREE_MODELS.every(m => m.tier === 'free' && /-(free|contributor)$/.test(m.id)));
  assert.deepEqual(FREE_MODELS.map(m => m.id), [...GO_FALLBACK_MODELS]);
  assert.ok(GO_MODELS.every(m => m.tier === 'go'));
  for (const id of ['deepseek-v4-pro', 'qwen3.8-flash', 'kimi-k3', 'glm-5.3-flash']) assert.equal(tierOf(id), 'go', id);
  for (const id of ['gpt-6.2-sol', 'gemini-4-hydrogen']) assert.equal(tierOf(id), null, `${id} is not on OpenCode Go`);
  for (const id of ['beam-contributor', 'subq-savant-1.4-free', 'iceman-contributor-free']) assert.equal(tierOf(id), 'free', id);
  // Not served by Go (hy4/longcat/beam -free answer "isn't included in OpenCode Go"); muse-ember thinks away its whole budget.
  for (const id of ['mimo-v2.5', 'mimo-v2.5-pro', 'big-pickle', 'glm-5.3-flash-free', 'hy4-flash-free', 'longcat-2.5-free', 'beam-free', 'muse-ember-1.1-free']) assert.equal(tierOf(id), null, `${id}: deprecated or not on Go`);
  assert.equal(GO_MODELS.length + FREE_MODELS.length, 31);
  assert.equal(tierOf('not-a-model'), null);
  assert.equal(findModel('go', 'deepseek-v4-pro')?.label, 'DeepSeek V4 Pro');
  assert.equal(modelLabelFor('beam-contributor'), 'Beam');
  assert.equal(modelLabelFor('unknown-id'), 'unknown-id');
});

test('the picked shared model travels as X-Shared-Model, never as a key identity', () => {
  assert.deepEqual(requestHeaders(null, 's', '', 'kimi-k3'), { 'X-Session-Id': 's', 'X-Shared-Model': 'kimi-k3' });
  assert.equal(requestHeaders(null, 's', '', '')['X-Shared-Model'], undefined);
  assert.equal(modelLabel(null, shared, 'kimi-k3'), 'Free · Kimi K3');
  assert.equal(modelLabel(null, shared), 'Free · DeepSeek V4.1 Flash');
});

test('an exhausted OpenCode free model gets a plain explanation and a way forward', () => {
  const e = friendlyError(new Error('Free usage limit reached. Free models work in OpenCode; subscribe to OpenCode Go'), { usingSharedModel: true })!;
  assert.equal(e.title, 'That free model is full right now');
  assert.match(e.message, /Go model/);
  assert.equal(e.canRetry, false);
});

test('each shared model is routed to the OpenCode service that serves it', () => {
  assert.equal(providerFor('deepseek-v4.1-flash'), 'opencode-go');
  assert.equal(providerFor('kimi-k3'), 'opencode-go');
  assert.equal(providerFor('beam-contributor'), 'opencode-go');
  assert.equal(providerFor('unknown'), 'opencode-go');
});

test('2D review: both reviewers can see, take turns after a refusal, and the judge is never the critic', () => {
  for (const id of REVIEW_MODELS) assert.equal(canSeeImages(id), true, id);
  assert.notEqual(reviewModelFor('x', 'opencode-go', 'critic'), reviewModelFor('x', 'opencode-go', 'critic', { refused: 1 }));
  for (const critic of REVIEW_MODELS) assert.notEqual(reviewModelFor('x', 'opencode-go', 'judge', { critic }), critic);
  assert.equal(reviewModelFor('my-model', 'openai', 'judge'), 'my-model');
});

test('only local development may pick the shared model; the hosted site is fixed', () => {
  for (const url of ['http://localhost:3001/api/chat', 'http://127.0.0.1:8787/api/config']) assert.equal(loopbackRequest(new Request(url)), true, url);
  // The routed URL decides, not a Host header a client can set.
  for (const url of ['https://netra.arisyn.studio/api/chat', 'https://localhost.example.com/api/chat']) assert.equal(loopbackRequest(new Request(url, { headers: { host: 'localhost' } })), false, url);
});

test('a used-up Go plan reads its reset time; other 429s are not plan refusals', () => {
  const now = 1_000_000;
  assert.equal(goLimitReset('OpenCode Go usage limit reached (5-hour, resets in 24m).', now), now + 24 * 60_000);
  assert.equal(goLimitReset('{"error":{"type":"GoUsageLimitError","message":"... resets in 1h 5m"}}', now), now + 65 * 60_000);
  assert.equal(goLimitReset('Rate limit exceeded', now), undefined);
});

test('the shared key falls back to free models when the plan is used up, then says it is out of fuel', async () => {
  const seen: string[] = [];
  let freeOk = true;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const mock: typeof fetch = async (_url, init) => {
    const b = JSON.parse(String(init!.body));
    seen.push(b.model + (b.reasoning_effort ? `:${b.reasoning_effort}` : ''));
    if (b.model === DEFAULT_SHARED_MODEL) return json(429, { error: { type: 'GoUsageLimitError', message: 'OpenCode Go usage limit reached (5-hour, resets in 24m). Use balance at https://opencode.ai/console/org_X/go' } });
    if (!freeOk || b.model !== GO_FALLBACK_MODELS[0]) return json(400, { error: { message: 'unavailable' } });
    return json(200, { id: 'x', object: 'chat.completion', created: 1, model: b.model, choices: [{ index: 0, message: { role: 'assistant', content: 'from ' + b.model }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
  };
  const call = (fallback: boolean, meter = newMeter()) => generateText({
    model: languageModel('opencode-go', 'k', DEFAULT_SHARED_MODEL, 's', { retry: { fetch: mock, sleep: async () => {} }, meter, fallback }) as never,
    prompt: 'hi', maxRetries: 0, providerOptions: { openai: { reasoningEffort: 'none' } },
  });
  const meter = newMeter();
  assert.equal((await call(true, meter)).text, 'from beam-contributor');
  assert.deepEqual(seen.splice(0), ['deepseek-v4.1-flash:none', 'beam-contributor']);
  assert.equal(meter.fallback?.model, 'beam-contributor');
  assert.ok(Math.abs((meter.fallback!.resetAt! - Date.now()) - 24 * 60_000) < 5_000);
  // Later calls in the same isolate skip the plan until it resets.
  await call(true);
  assert.deepEqual(seen.splice(0), ['beam-contributor']);
  freeOk = false;
  await assert.rejects(call(true), /out of fuel.*resets in 2[34]m/);
  assert.deepEqual(seen.splice(0), [...GO_FALLBACK_MODELS]);
  // Someone's own key is never rerouted to Netra's fallbacks.
  await assert.rejects(call(false), /usage limit reached/);
  assert.ok(seen.every(m => m.startsWith(DEFAULT_SHARED_MODEL)));
});

test('out of fuel and used-up plans explain when it comes back and offer a key', () => {
  const fuel = friendlyError(new Error('Generation failed: Netra is out of fuel: the shared plan and the free models are used up (resets in 24m).'), { usingSharedModel: true })!;
  assert.equal(fuel.kind, 'fuel');
  assert.equal(fuel.retryAfterSec, 1440);
  assert.equal(fuel.needsKey, true);
  const own = friendlyError(new Error('OpenCode Go usage limit reached (5-hour, resets in 1h 5m).'))!;
  assert.equal(own.title, 'Your plan is used up for now');
  assert.match(own.message, /1 h 5 min/);
  assert.equal(own.retryAfterSec, 3900);
});
