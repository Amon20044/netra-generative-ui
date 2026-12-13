import test from 'node:test';
import assert from 'node:assert/strict';
import { readArtifactStream, RunSseDecoder, type RunEvent } from 'netra-engine/stream';
import { foldRunEvents } from 'netra-engine/client';
import { POST as chat } from '../app/api/chat/route.ts';
import { GET as runGet, POST as runPost } from '../app/api/run/route.ts';
import { visitorModules } from '../app/lib/agent.ts';
import { agentBody, DEFAULT_AGENT_PREFS } from '../app/lib/agent-settings.ts';

const CARD = `Here is the idea.\n\n<netra-ui use="callout">${JSON.stringify({ type: 'info', title: 'Sample', text: 'Example data' })}</netra-ui>`;

function completion(text: string) {
  const chunk = { id: 'test', object: 'chat.completion.chunk', model: 'model', created: 0, choices: [{ index: 0, finish_reason: 'stop', delta: { content: text } }] };
  return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } });
}

function post(session: string, agent?: unknown, ip = '198.51.100.140', extra: Record<string, unknown> = {}) {
  return new Request('https://netra.test/api/chat', {
    method: 'POST',
    headers: { 'cf-connecting-ip': ip, 'x-shared-model': 'qwen3.8-flash', 'x-session-id': session },
    body: JSON.stringify({ mode: 'flow', messages: [{ role: 'user', content: 'Make a dashboard of events.' }], ...(agent !== undefined ? { agent } : {}), ...extra }),
  });
}

async function runEvents(res: Response): Promise<RunEvent[]> {
  const out: RunEvent[] = [];
  for await (const _ of readArtifactStream(res, undefined, { onRunEvent: (e) => out.push(e) })) void _;
  return out;
}

test('every answer is a run: ids, ordered events, narration, a task graph, and the answer intact', async (t) => {
  process.env.OPENCODE_API_KEY = 'unit-test';
  t.mock.method(globalThis, 'fetch', async () => completion(CARD));
  const res = await chat(post('session-a'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-netra-protocol'), 'run');
  const id = res.headers.get('x-netra-run')!;
  assert.match(id, /^run_[\w]{8,}/);
  const events = await runEvents(res);
  assert.deepEqual(events.map((e) => e.seq), events.map((_, i) => i + 1));
  const state = foldRunEvents(events);
  assert.equal(state.status, 'completed');
  assert.ok(state.narration.length > 0 && state.order.includes('intent') && state.order.includes('compose'));
  assert.ok(events.some((e) => e.type === 'artifact.completed'));
  assert.ok(state.order.includes('check'), 'repair is on by default: visuals are checked');
  assert.ok(events.every((e) => !JSON.stringify(e).includes('unit-test')), 'no secret ever appears in an event');

  // The same session can replay it; another session cannot see it.
  const replay = await runGet(new Request(`https://netra.test/api/run?id=${id}&after=3`, { headers: { 'x-session-id': 'session-a' } }));
  assert.equal(replay.status, 200);
  const decoder = new RunSseDecoder();
  const tail = [...decoder.push(await replay.text())];
  assert.deepEqual(tail.map((e) => e.seq), events.slice(3).map((e) => e.seq));
  assert.equal((await runGet(new Request(`https://netra.test/api/run?id=${id}`, { headers: { 'x-session-id': 'session-b' } }))).status, 404);
  assert.equal((await runGet(new Request(`https://netra.test/api/run?id=${id}`))).status, 404, 'no session, no replay');
  assert.equal((await runPost(new Request('https://netra.test/api/run', { method: 'POST', headers: { 'x-session-id': 'session-b' }, body: JSON.stringify({ id, command: { type: 'cancel' } }) }))).status, 404);
});

test('the visitor can switch modules off per request; unknown or malformed switches are ignored', async (t) => {
  process.env.OPENCODE_API_KEY = 'unit-test';
  t.mock.method(globalThis, 'fetch', async () => completion(CARD));
  const off = foldRunEvents(await runEvents(await chat(post('session-c', { repair: false }, '198.51.100.141'))));
  assert.equal(off.status, 'completed');
  assert.ok(!off.order.includes('check'), 'Repair off: no review stage at all');
  const junk = foldRunEvents(await runEvents(await chat(post('session-d', { repair: 'yes', evil: { enabled: true }, events: { narration: false } }, '198.51.100.142'))));
  assert.ok(junk.order.includes('check'), 'a bad switch changes nothing');
  assert.ok(junk.narration.length > 0, 'narration is controlled by the app, not the visitor');

  assert.equal(visitorModules({ events: { narration: false } }), undefined);
  assert.deepEqual(visitorModules({ research: { enabled: false }, repair: { model: false, geometry: 99 } }), { research: { enabled: false }, repair: { model: false, geometry: 2 } });
  assert.deepEqual(agentBody(DEFAULT_AGENT_PREFS), { repair: { model: false, geometry: 0 } });
  assert.deepEqual(agentBody({ ...DEFAULT_AGENT_PREFS, repair: false, research: false }), { repair: false, research: { enabled: false } });
  assert.deepEqual(agentBody({ ...DEFAULT_AGENT_PREFS, 'repair.model': true, 'repair.geometry': false }), { repair: { geometry: 0 } });
});

test('Stop reaches the server: the run is cancelled, the model call is aborted, and the stream ends with run.cancelled', async (t) => {
  process.env.OPENCODE_API_KEY = 'unit-test';
  let aborted = false;
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => { aborted = true; reject(new DOMException('aborted', 'AbortError')); });
  }));
  const res = await chat(post('session-e', undefined, '198.51.100.143'));
  const id = res.headers.get('x-netra-run')!;
  const reading = runEvents(res);
  await new Promise((r) => setTimeout(r, 50));
  const stop = await runPost(new Request('https://netra.test/api/run', { method: 'POST', headers: { 'x-session-id': 'session-e' }, body: JSON.stringify({ id, command: { type: 'cancel' } }) }));
  assert.equal(stop.status, 200);
  const events = await reading;
  assert.equal(events.at(-1)?.type, 'run.cancelled');
  assert.equal(aborted, true, 'the in-flight model request saw the abort');
});

test('saved components come back to the model; built-in ids and oversized sources are refused; 3D off removes 3D from the prompt', async (t) => {
  process.env.OPENCODE_API_KEY = 'unit-test';
  const prompts: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => { prompts.push(String(init?.body ?? '')); return completion(CARD); });
  const templates = { 'event-row': '<div class="nx-card">{{title}} at {{time}}</div>', 'stat-grid': '<b>hijack</b>', 'huge-card': 'x'.repeat(37_000) };
  const state = foldRunEvents(await runEvents(await chat(post('session-f', { build3d: { enabled: false } }, '198.51.100.144', { templates }))));
  assert.equal(state.status, 'completed');
  const writer = prompts.find((p) => p.includes('AVAILABLE COMPONENTS')) ?? '';
  assert.match(writer, /event-row/, 'the saved component is offered');
  assert.doesNotMatch(writer, /hijack|huge-card/, 'a built-in id cannot be replaced and oversized sources are dropped');
  assert.ok(prompts.every((p) => !p.includes('3D SCENES')), '3D off: no 3D rules in any prompt');
  assert.ok(state.narration.every((n) => !/web\.search|tool call/i.test(n.text)), 'plain words only');
});
