import test from 'node:test';
import assert from 'node:assert/strict';
import { canGenerate, requestHeaders, modelLabel, friendlyError, formatDuration, usesSharedModel, type SharedInfo } from '../app/lib/connection.ts';
import type { ProviderConfig } from '../app/lib/sessions.ts';

const shared: SharedInfo = { enabled: true, provider: 'opencode-go', model: 'deepseek-v4.1-flash', limit: 5, windowSec: 300, remaining: 3, resetAt: null };
const off: SharedInfo = { ...shared, enabled: false };
const own = (over: Partial<ProviderConfig> = {}): ProviderConfig => ({ provider: 'opencode-go', apiKey: 'k', modelId: 'deepseek-v4.1-flash', ...over });

test('first-time visitors can generate immediately when the free model is on', () => {
  assert.equal(canGenerate(null, shared), true);
  assert.equal(canGenerate(null, off), false);
  assert.equal(canGenerate(null, null), false, 'unknown until /api/config answers');
  assert.equal(canGenerate(own({ apiKey: '  ' }), shared), true, 'a saved display name without a model key still uses the free model');
  assert.equal(canGenerate(own({ apiKey: '', provider: 'openai' }), shared), false, 'another provider needs its own key');
  assert.equal(canGenerate(own(), off), true);
});

test('headers: keyless sends only the session id, keyed sends the full identity', () => {
  assert.deepEqual(requestHeaders(null, 's1'), { 'X-Session-Id': 's1' });
  assert.deepEqual(requestHeaders(own({ apiKey: '' }), 's1'), { 'X-Session-Id': 's1' });
  assert.deepEqual(requestHeaders(own({ apiKey: '', provider: 'openai' }), 's1'), { 'X-Session-Id': 's1', 'X-Provider': 'openai' });
  assert.deepEqual(requestHeaders(own({ apiKey: ' secret ' }), 's1'), { 'X-Session-Id': 's1', 'X-Provider': 'opencode-go', 'X-Api-Key': 'secret', 'X-Model-Id': 'deepseek-v4.1-flash' });
  assert.deepEqual(requestHeaders(null, ''), {});
  assert.deepEqual(requestHeaders(null, 's1', 'tok'), { 'X-Session-Id': 's1', 'X-Unlimited-Token': 'tok' });
  assert.equal(requestHeaders(own({ apiKey: 'k' }), 's1', 'tok')['X-Unlimited-Token'], 'tok');
});

test('labels name the model and say when it is free', () => {
  assert.equal(modelLabel(null, shared), 'Free · DeepSeek V4.1 Flash');
  assert.equal(modelLabel(null, { ...shared, unlimited: true }), 'Unlimited · DeepSeek V4.1 Flash');
  assert.equal(modelLabel(own({ modelId: 'gpt-4o' }), shared), 'gpt-4o');
  assert.equal(modelLabel(null, off), 'Connect model');
  assert.equal(usesSharedModel(own(), shared), false);
});

test('rate limit becomes a countdown with a way out; nothing leaks raw provider text', () => {
  const e = friendlyError({ message: 'You have used the 5 free generations for now. Try again in 4 minutes.', status: 429, serverCode: 'rate_limited', retryAfterSec: 240 }, { usingSharedModel: true })!;
  assert.equal(e.title, 'Free limit reached'); assert.equal(e.retryAfterSec, 240); assert.equal(e.needsKey, true); assert.equal(e.canRetry, true);
  assert.equal(friendlyError({ status: 401, serverCode: 'key_required', message: 'Add your model API key in Connections to continue.' })!.needsKey, true);
  const rejected = friendlyError(new Error('Artifact generation failed: 401 {"error":{"message":"Incorrect API key provided: sk-live-abc123"}}'))!;
  assert.equal(rejected.title, 'Your API key was rejected');
  assert.doesNotMatch(rejected.message, /sk-live/);
  assert.equal(friendlyError(new Error('Invalid credential'))!.title, 'Your API key was rejected');
  assert.equal(friendlyError(new Error('Artifact generation failed: 503 overloaded'))!.title, 'The model is busy');
  assert.equal(friendlyError(new TypeError('Failed to fetch'))!.title, 'You seem to be offline');
  assert.equal(friendlyError({ status: 502, message: 'Request failed with status 502' })!.canRetry, true);
  assert.equal(friendlyError({ status: 413, message: 'Too long.' })!.canRetry, false);
  assert.equal(friendlyError(new Error('weird'))!.title, 'Something went wrong');
  assert.equal(friendlyError(null), null);
  // A provider-side 429 for a BYOK user is "capacity", not "free limit".
  assert.equal(friendlyError(new Error('Artifact generation failed: 429 rate limit'))!.title, 'The model is at capacity');
});

test('duration formatting', () => {
  assert.equal(formatDuration(0), '0s'); assert.equal(formatDuration(59.2), '1:00'); assert.equal(formatDuration(61), '1:01'); assert.equal(formatDuration(300), '5:00'); assert.equal(formatDuration(-4), '0s');
});
