import test from 'node:test';
import assert from 'node:assert/strict';
import { readArtifactStream, type ArtifactStreamEvent } from 'netra-engine';
import { POST as chat } from '../app/api/chat/route.ts';
import { clientKey, getLimiter } from '../app/lib/rate-limit.ts';

function request(prompt: string, mode: 'flow' | 'markdown', headers: Record<string, string> = {}) {
  return new Request('https://netra.test/api/chat', {
    method: 'POST', headers,
    body: JSON.stringify({ mode, messages: [{ role: 'user', content: prompt }] }),
  });
}

function completion(text: string) {
  const chunk = { id: 'test', object: 'chat.completion.chunk', model: 'model', created: 0,
    choices: [{ index: 0, finish_reason: 'stop', delta: { content: text } }] };
  return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

async function answer(req: Request) {
  const res = await chat(req);
  assert.equal(res.status, 200);
  const events: ArtifactStreamEvent[] = [];
  for await (const event of readArtifactStream(res)) events.push(event);
  return events;
}

test('the shared allowance follows the final SSE outcome across compose and optional model calls', async (t) => {
  const oldKey = process.env.OPENCODE_API_KEY;
  process.env.OPENCODE_API_KEY = 'unit-test';
  t.after(() => {
    if (oldKey === undefined) delete process.env.OPENCODE_API_KEY;
    else process.env.OPENCODE_API_KEY = oldKey;
  });
  type Reply = string | { error: string };
  let replies: Reply[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
    assert.match(String(url), /^https:\/\/opencode\.ai\//);
    assert.equal(JSON.parse(String(init?.body)).stream, true);
    assert.ok(replies.length, 'unexpected model call');
    const reply = replies.shift()!;
    return typeof reply === 'string' ? completion(reply) : Response.json({ error: { message: reply.error } }, { status: 400 });
  });

  const limiter = await getLimiter('free');
  async function charged(prompt: string, mode: 'flow' | 'markdown', responses: Reply[]) {
    const req = request(prompt, mode, { 'cf-connecting-ip': '198.51.100.89', 'x-shared-model': 'qwen3.8-flash' });
    const key = await clientKey(req, 'free');
    const before = await limiter.peek(key);
    replies = responses;
    const events = await answer(req);
    assert.equal(replies.length, 0, 'every expected model call ran');
    return { events, cost: before.remaining - (await limiter.peek(key)).remaining };
  }

  for (const [mode, text] of [['markdown', ''], ['flow', '  \n\t']] as const) {
    const { events, cost } = await charged('Say hello', mode, [text]);
    assert.ok(events.some((e) => e.type === 'error'));
    assert.equal(cost, 0);
  }

  const enriched = await charged('Make a bar chart for monthly counts.', 'flow', ['Counts by month are as follows. '.repeat(20), { error: 'Optional generation failed.' }]);
  assert.ok(enriched.events.some((e) => e.type === 'stage' && e.id === 'enrich' && e.status === 'error'));
  assert.ok(enriched.events.some((e) => e.type === 'message_done' && e.content.startsWith('Counts')));
  assert.equal(enriched.cost, 1);

  const data = { type: 'error', title: 'Sample event', text: 'Example data' };
  const card = await charged('Make a dashboard of events.', 'flow', [`<netra-ui use="callout">${JSON.stringify(data)}</netra-ui>`]);
  const start = card.events.find((e) => e.type === 'artifact_start');
  assert.deepEqual(start?.data, data);
  assert.equal(card.cost, 1, 'a nested data field can never refund a successful answer');
});

test('custom model IDs travel verbatim and compatible deployments can supply their own sampling defaults', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
    calls++;
    assert.equal(String(url), 'https://provider.example/v1/chat/completions');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, 'org/model@stable');
    if ('temperature' in body) return Response.json({ error: { message: 'This deployment uses fixed sampling.' } }, { status: 400 });
    return completion('Ready');
  });
  const events = await answer(request('Say hello', 'markdown', {
    'x-provider': 'custom', 'x-api-key': 'test', 'x-model-id': 'org/model@stable', 'x-base-url': 'https://provider.example/v1',
  }));
  assert.equal(calls, 1);
  assert.ok(events.some((e) => e.type === 'message_done' && e.content === 'Ready'));
});
