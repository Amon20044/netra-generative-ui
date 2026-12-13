import test from 'node:test';
import assert from 'node:assert/strict';
import { safeBaseURL, languageModel } from '../app/lib/providers.ts';
import { requestHeaders } from '../app/lib/connection.ts';

test('an OpenAI-compatible endpoint must be public https, with no credentials or query in it', () => {
  assert.equal(safeBaseURL('https://api.together.xyz/v1/'), 'https://api.together.xyz/v1');
  assert.equal(safeBaseURL(' https://my-llm.example.com:8443/openai/v1 '), 'https://my-llm.example.com:8443/openai/v1');
  for (const bad of [
    'http://api.example.com/v1', 'https://localhost:8000/v1', 'https://127.0.0.1/v1', 'https://10.0.0.5/v1', 'https://192.168.1.10/v1',
    'https://172.20.0.1/v1', 'https://169.254.169.254/latest', 'https://[::1]/v1', 'https://[fd00::1]/v1', 'https://user:pw@api.example.com/v1',
    'https://api.example.com/v1?x=1', 'https://intranet/v1', 'https://svc.internal/v1', 'not a url', '',
  ]) assert.throws(() => safeBaseURL(bad), Error, bad);
});

test('the custom provider needs an endpoint, and the endpoint only travels for that provider', () => {
  assert.throws(() => languageModel('custom', 'k', 'm', 's'), /endpoint/);
  assert.ok(languageModel('custom', 'k', 'my-model', 's', { baseURL: 'https://api.example.com/v1' }));
  assert.throws(() => languageModel('custom-anthropic', 'k', 'm', 's'), /endpoint/);
  assert.ok(languageModel('custom-anthropic', 'k', 'claude-x', 's', { baseURL: 'https://gateway.example.com/v1' }));
  assert.throws(() => languageModel('custom-anthropic', 'k', 'm', 's', { baseURL: 'https://127.0.0.1/v1' }), /private|local/);
  assert.equal(requestHeaders({ provider: 'custom-anthropic', apiKey: 'k', modelId: 'm', baseURL: 'https://g.example.com/v1' }, 's')['X-Base-Url'], 'https://g.example.com/v1');
  assert.equal(requestHeaders({ provider: 'custom', apiKey: 'k', modelId: 'm', baseURL: 'https://api.example.com/v1' }, 's')['X-Base-Url'], 'https://api.example.com/v1');
  assert.equal(requestHeaders({ provider: 'openai', apiKey: 'k', modelId: 'm', baseURL: 'https://evil.example.com' }, 's')['X-Base-Url'], undefined);
});
