// node --test benchmarks/headtohead/tests/   (run with OPENCODE_API_KEY unset)
import { test } from "node:test";
import assert from "node:assert/strict";
import { planCalls, requestBody } from "../scripts/live.mjs";
import { netraBodyRenderable } from "../scripts/evaluate.mjs";
import { median, minMax, buildRecords, summarize } from "../scripts/aggregate.mjs";
import { LIVE_FORMATS, MODELS, PROMPT_IDS, MAX_TOKENS } from "../scripts/common.mjs";

test("plan: 96 calls, prompt-major interleaving across formats", () => {
  const calls = planCalls();
  assert.equal(calls.length, LIVE_FORMATS.length * MODELS.length * PROMPT_IDS.length);
  // the first |formats|*|models| calls all share one prompt, so formats are interleaved within a prompt
  const firstPrompt = new Set(calls.slice(0, LIVE_FORMATS.length * MODELS.length).map((c) => c.promptId));
  assert.equal(firstPrompt.size, 1);
});

test("request body: same cap, no temperature, deepseek-only reasoning_effort", () => {
  const b = requestBody({ model: "deepseek-v4.1-flash", prompt: "p" }, "sys");
  assert.equal(b.max_tokens, MAX_TOKENS);
  assert.equal("temperature" in b, false);
  assert.equal(b.reasoning_effort, "none");
  const g = requestBody({ model: "gpt-6-luna", prompt: "p" }, "sys");
  assert.equal("reasoning_effort" in g, false);
  assert.equal(g.stream, true);
});

test("netra JSON blocks: renderable only once a balanced object closes", () => {
  assert.equal(netraBodyRenderable('{"columns":[{"name":"A"'), false);
  assert.equal(netraBodyRenderable('{"columns":[{"name":"A"}]}'), true);
  assert.equal(netraBodyRenderable('{"s":"}{"'), false); // braces inside strings are ignored: still open
  assert.equal(netraBodyRenderable('{"s":"}{"}'), true); // closes after the string
  assert.equal(netraBodyRenderable('<style>.a{}</style>'), false);
  assert.equal(netraBodyRenderable('<div class="x">'), true);
});

test("median and minMax", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([]), null);
  assert.deepEqual(minMax([5, 1, 9]), { min: 1, max: 9, median: 5, n: 3 });
});

test("aggregation: one record per raw file, null where unmeasured", () => {
  const raw = { format: "html-control", model: "m", promptId: "p", status: "ok", attempts: 1, timing: { firstTokenMs: 10, totalMs: 1010 }, usage: { completion: 100, prompt: 5, reasoning: null, costUsd: null, source: "provider" }, outputChars: 400 };
  const recs = buildRecords([raw], []);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].costUsd, null);
  assert.equal(recs[0].tokensPerSec.value, 100 / 1);
  assert.equal(recs[0].firstRenderableMs, null);
  assert.match(recs[0].machine.note, /not recorded/);
  const s = summarize(recs);
  assert.equal(s[0].n, 1);
});
