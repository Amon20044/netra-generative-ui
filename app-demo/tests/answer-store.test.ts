import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './cloud-fixture.ts';
import { createAnswerRecorder } from '../app/lib/answer-store.ts';
import { loadChat } from '../app/lib/cloud-store.ts';
import { setCloudBindings } from '../app/lib/cloud-db.ts';

test('a long answer is checkpointed while it streams, and the final save replaces the checkpoint', async (t) => {
  const { db, bucket } = await setup();
  t.after(() => setCloudBindings(null));
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const rec = createAnswerRecorder({ db, bucket, owner: 'dev:abc', chatId: 'chat_checkpoint1', prompt: 'Explain tides' })!;
  assert.ok(rec);

  rec.push([{ type: 'message_delta', messageId: 'm', delta: 'The moon pulls ' } as never]);
  assert.equal(rec.checkpoint(), undefined, 'not yet due');
  now += 7_000;
  await rec.checkpoint();
  let saved = await loadChat(db, bucket, 'dev:abc', 'chat_checkpoint1');
  const mid = saved.messages[saved.messages.length - 1] as { role: string; content: string; error?: { code?: string } };
  assert.equal(mid.role, 'assistant');
  assert.equal(mid.content, 'The moon pulls ');
  assert.equal(mid.error?.code, 'stream_interrupted', 'a checkpoint reads as unfinished until the end');

  now += 1_000;
  assert.equal(rec.checkpoint(), undefined, 'at most one checkpoint every few seconds');
  now += 7_000;
  assert.equal(rec.checkpoint(), undefined, 'nothing new, nothing saved');

  rec.push([{ type: 'message_delta', messageId: 'm', delta: 'the oceans.' } as never, { type: 'done' } as never]);
  await rec.finish('done');
  saved = await loadChat(db, bucket, 'dev:abc', 'chat_checkpoint1');
  const users = (saved.messages as Array<{ role: string }>).filter((m) => m.role === 'user');
  const last = saved.messages[saved.messages.length - 1] as { content: string; error?: unknown };
  assert.equal(users.length, 1, 'the turn is replaced, never duplicated');
  assert.equal(last.content, 'The moon pulls the oceans.');
  assert.equal(last.error, undefined, 'the finished answer is clean');
  assert.equal(rec.checkpoint(), undefined, 'no checkpoints after the final save');
});
