import test from 'node:test';
import assert from 'node:assert/strict';
import { providerOptionsFor, modelCallSettings } from '../app/lib/providers.ts';
import { reasoningFromHeader } from '../app/lib/reasoning.ts';

test('thinking level: off keeps DeepSeek in its fastest mode; a chosen level is passed to the model and drops the fixed temperature', () => {
  assert.deepEqual(providerOptionsFor('opencode-go', 'deepseek-v4.1-flash'), { openai: { reasoningEffort: 'none' } });
  assert.deepEqual(providerOptionsFor('opencode-go', 'deepseek-v4.1-flash', 'high'), { openai: { reasoningEffort: 'high' } });
  assert.deepEqual(providerOptionsFor('opencode-go', 'qwen4-max', 'medium'), { openai: { reasoningEffort: 'medium' } });
  assert.equal(modelCallSettings('opencode-go', 'deepseek-v4.1-flash', 0.7, 'low').temperature, undefined, 'reasoning models choose their own sampling');
  assert.equal(modelCallSettings('opencode-go', 'deepseek-v4.1-flash', 0.7).temperature, 0.7);
  assert.equal(reasoningFromHeader('high'), 'high');
  assert.equal(reasoningFromHeader('off'), undefined);
  assert.equal(reasoningFromHeader('instant'), 'instant', 'Instant pins the fastest mode even when a plan would think');
  assert.equal(reasoningFromHeader('auto'), undefined, 'Auto sends nothing: each call uses the level its plan earned');
  assert.equal(reasoningFromHeader('max; drop table'), undefined, 'only known levels pass');
});
