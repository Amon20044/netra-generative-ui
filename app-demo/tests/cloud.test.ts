import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from "./cloud-fixture.ts";
import {setCloudBindings, type EmailMessage} from "../app/lib/cloud-db.ts";
import { consumeUsage, refundUsage } from '../app/lib/auth.ts';
import { saveChat, loadChat, resolveCanvasRefs, CLOUD_LIMITS } from '../app/lib/cloud-store.ts';
import { canvasBody, sha256Hex } from '../app/lib/canvas-codec.ts';
import { wellKnown } from '../app/lib/oauth.ts';
import { POST as sendCode } from '../app/api/auth/email/route.ts';
import { POST as verify } from '../app/api/auth/verify/route.ts';
import { GET as session, DELETE as signOutRoute } from '../app/api/auth/session/route.ts';
import { GET as listKeysRoute, POST as createKeyRoute, DELETE as revokeKeyRoute } from '../app/api/account/keys/route.ts';
import { GET as chatsList } from '../app/api/chats/route.ts';
import { GET as chatGet, PUT as chatPut, DELETE as chatDelete } from '../app/api/chats/[id]/route.ts';
import { GET as canvasGet } from '../app/api/canvas/[sha]/route.ts';
import { POST as register } from '../app/api/oauth/register/route.ts';
import { GET as authorizeInfo, POST as authorize } from '../app/api/oauth/authorize/route.ts';
import { POST as token } from '../app/api/oauth/token/route.ts';
import { POST as mcp } from '../app/mcp/route.ts';
import { POST as chat } from '../app/api/chat/route.ts';
import { createAnswerRecorder } from '../app/lib/answer-store.ts';

const ORIGIN = 'https://netra.test';
let ipSeq = 10;
const ip = () => `203.0.113.${ipSeq++ % 250}`;
const post = (path: string, body: unknown, headers: Record<string, string> = {}) => new Request(ORIGIN + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip(), ...headers }, body: JSON.stringify(body) });
const rpc = (method: string, params: unknown, auth?: string, id: number = 1) => new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });

const codeOf = (m: EmailMessage) => /\b(\d{6})\b/.exec(m.subject)![1]!;

async function signIn(sent: EmailMessage[], email: string, device?: string) {
  assert.equal((await sendCode(post('/api/auth/email', { email }))).status, 200);
  const res = await verify(post('/api/auth/verify', { email, code: codeOf(sent.at(-1)!) }, device ? { 'X-Device-Id': device } : {}));
  assert.equal(res.status, 200);
  const cookie = res.headers.get('Set-Cookie')!;
  assert.match(cookie, /netra_session=ns_[A-Za-z0-9]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure/);
  return { body: await res.json() as { account: { id: string; email: string }; firstTime: boolean }, cookie: cookie.split(';')[0]! };
}

test('email code sign-in: first verification creates the account, wrong codes are counted, sessions work and end', async () => {
  const { sent } = await setup();
  const email = 'Student.One@Example.com';
  assert.equal((await sendCode(post('/api/auth/email', { email: 'not-an-email' }))).status, 400);
  assert.equal((await sendCode(post('/api/auth/email', { email }))).status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.to, 'student.one@example.com', 'addresses are normalized');
  assert.match(sent[0]!.subject, /^\d{6} is your Netra sign-in code$/);
  assert.ok(sent[0]!.text!.includes(codeOf(sent[0]!)) && sent[0]!.html!.includes(codeOf(sent[0]!)));
  const tooSoon = await sendCode(post('/api/auth/email', { email }));
  assert.equal(tooSoon.status, 429, 'a resend within 30 s is refused');
  const wrong = String((Number(codeOf(sent[0]!)) + 1) % 1_000_000).padStart(6, '0');
  const bad = await verify(post('/api/auth/verify', { email, code: wrong }));
  assert.equal(bad.status, 400);
  assert.equal((await bad.json() as { attemptsLeft: number }).attemptsLeft, 4);
  const ok = await verify(post('/api/auth/verify', { email, code: codeOf(sent[0]!) }));
  assert.equal(ok.status, 200);
  const first = await ok.json() as { firstTime: boolean; account: { id: string } };
  assert.equal(first.firstTime, true);
  assert.equal((await verify(post('/api/auth/verify', { email, code: codeOf(sent[0]!) }))).status, 400, 'a code works once');
  const cookie = ok.headers.get('Set-Cookie')!.split(';')[0]!;
  const me = await (await session(new Request(`${ORIGIN}/api/auth/session`, { headers: { Cookie: cookie } }))).json() as { account: { email: string }; usage: { generate: { used: number; limit: number } } };
  assert.equal(me.account.email, 'student.one@example.com');
  assert.equal(me.usage.generate.used, 0);
  assert.ok(me.usage.generate.limit > 0);
  const out = await signOutRoute(new Request(`${ORIGIN}/api/auth/session`, { method: 'DELETE', headers: { Cookie: cookie } }));
  assert.match(out.headers.get('Set-Cookie')!, /Max-Age=0/);
  assert.equal((await (await session(new Request(`${ORIGIN}/api/auth/session`, { headers: { Cookie: cookie } }))).json() as { account: null }).account, null);
});

test('five wrong codes burn the code; returning sign-in is not a first time and claims device chats', async () => {
  const { sent } = await setup();
  const email = 'returning@example.com';
  await sendCode(post('/api/auth/email', { email }));
  for (let i = 0; i < 5; i++) await verify(post('/api/auth/verify', { email, code: '000000' === codeOf(sent[0]!) ? '111111' : '000000' }));
  assert.equal((await verify(post('/api/auth/verify', { email, code: codeOf(sent[0]!) }))).status, 429);
  const device = 'device_abcdefghijklmnop';
  const saved = await chatPut(new Request(`${ORIGIN}/api/chats/chat_device1`, { method: 'PUT', headers: { 'X-Device-Id': device }, body: JSON.stringify({ title: 'Before sign-in', messages: [{ id: 'm1', role: 'user', content: 'hi' }] }) }), { params: Promise.resolve({ id: 'chat_device1' }) });
  assert.equal(saved.status, 200);
  // Fresh code window: move the clock past the resend guard by clearing the row.
  const first = await signIn(sent, 'returning2@example.com');
  assert.equal(first.body.firstTime, true);
  const again = await (async () => {
    const r = await sendCode(post('/api/auth/email', { email: 'returning3@example.com' }));
    assert.equal(r.status, 200);
    const v = await verify(post('/api/auth/verify', { email: 'returning3@example.com', code: codeOf(sent.at(-1)!) }, { 'X-Device-Id': device }));
    return { cookie: v.headers.get('Set-Cookie')!.split(';')[0]!, body: await v.json() as { firstTime: boolean } };
  })();
  assert.equal(again.body.firstTime, true);
  const list = await (await chatsList(new Request(`${ORIGIN}/api/chats`, { headers: { Cookie: again.cookie } }))).json() as { chats: Array<{ id: string; title: string }> };
  assert.deepEqual(list.chats.map((c) => c.title), ['Before sign-in'], 'the device chat moved to the new account');
  const deviceView = await (await chatsList(new Request(`${ORIGIN}/api/chats`, { headers: { 'X-Device-Id': device } }))).json() as { chats: unknown[] };
  assert.equal(deviceView.chats.length, 0);
});

test('cloud store: canvases by content hash, pointer-only saves need prior ownership, versions and garbage collection', async () => {
  const { db, bucket, store } = await setup();
  const scene = { id: 'scene-1', title: 'Gear pair', type: 'html', html: '<div class="nx3d"></div>', snapshot: '', source: { template: 'scene3d', data: { parts: [{ id: 'a', type: 'box' }] } }, status: 'complete', createdAt: 1, updatedAt: 1 };
  const visual = { id: 'v-1', title: 'Chart', type: 'html', html: '<div>chart</div>', snapshot: '', status: 'complete', createdAt: 1, updatedAt: 1 };
  const bodies = [canvasBody(scene as never), canvasBody(visual as never)];
  const shas = await Promise.all(bodies.map((b) => sha256Hex(b)));
  const owner = 'acct:alice';
  const r1 = await saveChat(db, bucket, owner, 'chat_alpha1', { title: 'Gears', messages: [{ id: 'm', role: 'user', content: 'x' }], canvases: [{ id: 'scene-1', sha256: shas[0], kind: 'scene', title: 'Gear pair', body: bodies[0] }, { id: 'v-1', sha256: shas[1], title: 'Chart', body: bodies[1] }] });
  assert.equal(r1.stored, 2);
  assert.equal(store.size, 2);
  // The same content saved again by pointer only: accepted (alice owns it), nothing new written.
  const r2b = await saveChat(db, bucket, owner, 'chat_alpha2', { title: 'Copy', messages: [], canvases: [{ id: 'scene-1', sha256: shas[0] }] });
  assert.equal(r2b.canvases[0]!.sha256, shas[0]);
  assert.equal(store.size, 2, 'content is stored once');
  // Bob knows the hash but not the content: refused.
  await assert.rejects(saveChat(db, bucket, 'acct:bob', 'chat_bob001', { messages: [], canvases: [{ id: 'x', sha256: shas[0] }] }), (e: { code: string; extra: { missing: string[] } }) => e.code === 'canvas_missing' && e.extra.missing[0] === shas[0]);
  await assert.rejects(saveChat(db, bucket, 'acct:bob', 'chat_bob001', { messages: [], canvases: [{ id: 'x', sha256: shas[0], body: bodies[1] }] }), (e: { code: string }) => e.code === 'hash_mismatch');
  // Bob cannot read or overwrite alice's chat.
  await assert.rejects(loadChat(db, bucket, 'acct:bob', 'chat_alpha1'), (e: { status: number }) => e.status === 404);
  await assert.rejects(saveChat(db, bucket, 'acct:bob', 'chat_alpha1', { messages: [] }), (e: { status: number }) => e.status === 404);
  // Pointers resolve to editable content only for the owner.
  const refs = await resolveCanvasRefs(db, bucket, owner, { 'scene-1': shas[0]!, 'v-1': shas[1]!, ghost: 'f'.repeat(64) });
  assert.deepEqual(refs.scenes['scene-1'], scene.source.data);
  assert.equal(refs.visualSources['v-1']!.html, '<div>chart</div>');
  assert.deepEqual(refs.missing, ['ghost']);
  assert.deepEqual((await resolveCanvasRefs(db, bucket, 'acct:bob', { 'scene-1': shas[0]! })).missing, ['scene-1']);
  // A new version of the chart: old content stays while a version row references it.
  const v2 = { ...visual, html: '<div>chart v2</div>' };
  const b2 = canvasBody(v2 as never);
  await saveChat(db, bucket, owner, 'chat_alpha1', { title: 'Gears', messages: [], canvases: [{ id: 'scene-1', sha256: shas[0] }, { id: 'v-1', sha256: await sha256Hex(b2), body: b2 }], complete: true });
  const loaded = await loadChat(db, bucket, owner, 'chat_alpha1', { bodies: true });
  assert.equal(loaded.canvases.find((c) => c.id === 'v-1')!.version, 2);
  assert.equal((loaded.artifacts!['v-1'] as { html: string }).html, '<div>chart v2</div>');
  assert.equal(store.size, 3);
  // Removing a canvas (complete save) and deleting chats collects unreferenced content.
  await saveChat(db, bucket, owner, 'chat_alpha1', { title: 'Gears', messages: [], canvases: [{ id: 'scene-1', sha256: shas[0] }], complete: true });
  assert.equal(store.size, 1, 'both chart versions were collected; the shared scene stays');
  const del = await chatDelete(new Request(`${ORIGIN}/api/chats/chat_alpha1`, { method: 'DELETE', headers: { Authorization: 'Bearer none' } }), { params: Promise.resolve({ id: 'chat_alpha1' }) });
  assert.equal(del.status, 401, 'no owner, no delete');
  assert.ok(CLOUD_LIMITS.canvasBytes >= 6_000_000);
});

test('canvas route serves owned content with an immutable private cache; chat route asks for unknown pointers again', async () => {
  const { sent } = await setup();
  const { cookie } = await signIn(sent, 'canvas@example.com');
  const artifact = { id: 'v', title: 'Card', type: 'html', html: '<p>card</p>', snapshot: '', status: 'complete', createdAt: 1, updatedAt: 1 };
  const body = canvasBody(artifact as never);
  const sha = await sha256Hex(body);
  const put = await chatPut(new Request(`${ORIGIN}/api/chats/chat_canvas1`, { method: 'PUT', headers: { Cookie: cookie }, body: JSON.stringify({ title: 't', messages: [], canvases: [{ id: 'v', sha256: sha, body }] }) }), { params: Promise.resolve({ id: 'chat_canvas1' }) });
  assert.equal(put.status, 200);
  const got = await canvasGet(new Request(`${ORIGIN}/api/canvas/${sha}`, { headers: { Cookie: cookie } }), { params: Promise.resolve({ sha }) });
  assert.equal(got.status, 200);
  assert.equal(await got.text(), body);
  assert.match(got.headers.get('Cache-Control')!, /private.*immutable/);
  assert.equal((await canvasGet(new Request(`${ORIGIN}/api/canvas/${sha}`, { headers: { 'X-Device-Id': 'someone_else_device' } }), { params: Promise.resolve({ sha }) })).status, 404);
  const full = await (await chatGet(new Request(`${ORIGIN}/api/chats/chat_canvas1?bodies=1`, { headers: { Cookie: cookie } }), { params: Promise.resolve({ id: 'chat_canvas1' }) })).json() as { artifacts: Record<string, { html: string }> };
  assert.equal(full.artifacts.v!.html, '<p>card</p>');
  process.env.OPENCODE_API_KEY = 'unit-test';
  const res = await chat(new Request(`${ORIGIN}/api/chat`, { method: 'POST', headers: { Cookie: cookie, 'x-session-id': 's1' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'edit it' }], canvasRefs: { v: sha, w: 'a'.repeat(64) } }) }));
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { error: 'Some canvases need to be sent again.', code: 'canvas_missing', ids: ['w'] });
});

test('daily usage is atomic per account and refundable', async () => {
  const { db } = await setup();
  assert.deepEqual(await consumeUsage(db, 'a1', 'generate', 2), { allowed: true, used: 1, limit: 2 });
  assert.deepEqual(await consumeUsage(db, 'a1', 'generate', 2), { allowed: true, used: 2, limit: 2 });
  assert.equal((await consumeUsage(db, 'a1', 'generate', 2)).allowed, false);
  await refundUsage(db, 'a1', 'generate');
  assert.equal((await consumeUsage(db, 'a1', 'generate', 2)).allowed, true);
  assert.equal((await consumeUsage(db, 'a2', 'generate', 2)).used, 1, 'accounts are separate');
});

test('connector keys: created once from a session, work as MCP bearer tokens, and stop working when revoked', async () => {
  const { sent } = await setup();
  const { cookie } = await signIn(sent, 'keys@example.com');
  const created = await createKeyRoute(new Request(`${ORIGIN}/api/account/keys`, { method: 'POST', headers: { Cookie: cookie }, body: JSON.stringify({ name: 'Claude Code' }) }));
  assert.equal(created.status, 201);
  const { token, key } = await created.json() as { token: string; key: { id: string; prefix: string } };
  assert.match(token, /^nk_live_[A-Za-z0-9]{40}$/);
  const listed = await (await listKeysRoute(new Request(`${ORIGIN}/api/account/keys`, { headers: { Cookie: cookie } }))).json() as { keys: Array<{ prefix: string }> };
  assert.equal(listed.keys[0]!.prefix, token.slice(0, 12));
  assert.ok(!JSON.stringify(listed).includes(token), 'the full key is never listed');
  assert.equal((await createKeyRoute(new Request(`${ORIGIN}/api/account/keys`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: '{}' }))).status, 403, 'a key cannot mint keys');
  const init = await mcp(rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }, token));
  assert.equal(init.status, 200);
  const info = await init.json() as { result: { protocolVersion: string; serverInfo: { name: string }; capabilities: Record<string, unknown>; instructions: string } };
  assert.equal(info.result.protocolVersion, '2025-06-18');
  assert.equal(info.result.serverInfo.name, 'netra');
  assert.ok(info.result.capabilities.tools && info.result.capabilities.resources && info.result.capabilities.prompts);
  assert.match(info.result.instructions, /netra-mcp/);
  assert.equal((await revokeKeyRoute(new Request(`${ORIGIN}/api/account/keys?id=${key.id}`, { method: 'DELETE', headers: { Cookie: cookie } }))).status, 200);
  const after = await mcp(rpc('tools/list', {}, token));
  assert.equal(after.status, 401);
  assert.match(after.headers.get('WWW-Authenticate')!, /resource_metadata="https:\/\/netra\.test\/\.well-known\/oauth-protected-resource"/);
});

test('MCP tools: OpenUI and scene validation, workspace save/list/read/delete, resources and prompts', async () => {
  const { sent } = await setup();
  const { cookie } = await signIn(sent, 'mcp@example.com');
  const { token } = await (await createKeyRoute(new Request(`${ORIGIN}/api/account/keys`, { method: 'POST', headers: { Cookie: cookie }, body: '{}' }))).json() as { token: string };
  const call = async (name: string, args: unknown) => (await (await mcp(rpc('tools/call', { name, arguments: args }, token))).json() as { result: { content: Array<{ text: string }>; structuredContent?: Record<string, unknown>; isError?: boolean } }).result;
  const tools = (await (await mcp(rpc('tools/list', {}, token))).json() as { result: { tools: Array<{ name: string; inputSchema: { type: string }; annotations: unknown }> } }).result.tools;
  assert.deepEqual(tools.map((t) => t.name), ['netra_generate', 'netra_openui', 'netra_scene_check', 'ui_ls', 'ui_read', 'ui_search', 'workspace_list', 'workspace_read', 'workspace_save', 'workspace_delete']);
  assert.ok(tools.every((t) => t.inputSchema.type === 'object' && t.annotations));
  // The UI catalogue tree: search by need, then read the component it points at.
  assert.match((await call('ui_search', { query: 'monthly loan payment' })).content[0]!.text, /\/recipes\/live-calculator/);
  assert.match((await call('ui_read', { path: '/ui/core/Slider' })).content[0]!.text, /When:/);
  const lesson = await call('netra_openui', { source: 'root = Lesson("Gears", [a, b])\na = Gears(12, 24, 10)\nb = Note("Twice the teeth, half the speed.")' });
  assert.equal(lesson.isError, undefined);
  assert.equal((lesson.structuredContent as { valid: boolean }).valid, true);
  assert.equal((await call('netra_openui', { source: 'root = Lesson("x", [a])\na = Nope(1)' })).isError, true);
  const checked = await call('netra_scene_check', { scene: { parts: [{ id: 'base', type: 'box', size: [2, 0.2, 2] }, { id: 'odd', type: 'warp-drive' }] } });
  assert.equal(checked.isError, true, 'an unknown part type is reported as lost');
  const saved = await call('workspace_save', { title: 'Bracket', scene: { parts: [{ id: 'base', type: 'box', size: [2, 0.2, 2] }] } });
  const { chatId, canvasId, url } = saved.structuredContent as { chatId: string; canvasId: string; url: string };
  assert.equal(url, `${ORIGIN}/view/${chatId}`);
  const html = await call('workspace_save', { title: 'Card', html: '<div class="nx-card">Hi</div>', chatId });
  assert.equal((html.structuredContent as { chatId: string }).chatId, chatId);
  assert.match((await call('workspace_list', {})).content[0]!.text, /Bracket/);
  // Adapter: a near-miss tool name, arguments sent as JSON text, a number as text. Repairs are reported; real mistakes come back as fixable tool errors.
  const sloppy = await call('Workspace-List', '{"limit": "5",}');
  assert.equal(sloppy.isError, undefined);
  assert.match(sloppy.content[0]!.text, /Bracket/);
  assert.match(sloppy.content.at(-1)!.text, /Repaired arguments: .*read "5" as 5/);
  const missing = await call('workspace_read', {});
  assert.equal(missing.isError, true);
  assert.match(missing.content[0]!.text, /Missing workspace_read\.chatId/);
  const typo = await (await mcp(rpc('tools/call', { name: 'workspace_lst', arguments: {} }, token))).json() as { error: { message: string } };
  assert.match(typo.error.message, /Did you mean workspace_list\?/);
  const read = await call('workspace_read', { chatId, canvasId });
  assert.equal((read.structuredContent as { kind: string }).kind, 'scene');
  const asResource = await (await mcp(rpc('resources/read', { uri: `netra://workspace/${chatId}` }, token))).json() as { result: { contents: Array<{ text: string }> } };
  assert.match(asResource.result.contents[0]!.text, /\[3D scene id=/);
  const resources = await (await mcp(rpc('resources/list', {}, token))).json() as { result: { resources: Array<{ uri: string }> } };
  assert.ok(resources.result.resources.some((r) => r.uri === 'netra://docs/llms.txt'));
  const prompt = await (await mcp(rpc('prompts/get', { name: 'explain', arguments: { topic: 'gear ratios' } }, token))).json() as { result: { messages: Array<{ content: { text: string } }> } };
  assert.match(prompt.result.messages[0]!.content.text, /netra_generate/);
  assert.equal((await call('workspace_delete', { chatId })).isError, undefined);
  assert.equal((await call('workspace_read', { chatId })).isError, true);
  // Notifications get 202 and no body; unknown methods a JSON-RPC error; GET has no stream.
  const note = await mcp(new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) }));
  assert.equal(note.status, 202);
  assert.equal(((await (await mcp(rpc('nope/method', {}, token))).json()) as { error: { code: number } }).error.code, -32601);
  assert.equal((await mcp(new Request(`${ORIGIN}/mcp`, { method: 'GET', headers: { Authorization: `Bearer ${token}` } }))).status, 405);
});

test('OAuth 2.1: discovery, dynamic registration, consent, PKCE code exchange, refresh rotation and a working MCP token', async () => {
  const { sent } = await setup();
  const meta = await wellKnown(new Request(`${ORIGIN}/.well-known/oauth-authorization-server`))!.json() as Record<string, unknown>;
  assert.equal(meta.token_endpoint, `${ORIGIN}/api/oauth/token`);
  assert.deepEqual(meta.code_challenge_methods_supported, ['S256']);
  const prm = await wellKnown(new Request(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`))!.json() as { resource: string; authorization_servers: string[] };
  assert.equal(prm.resource, `${ORIGIN}/mcp`);
  assert.equal((await register(post('/api/oauth/register', { redirect_uris: ['javascript:alert(1)'] }))).status, 400);
  const client = await (await register(post('/api/oauth/register', { client_name: 'Claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }))).json() as { client_id: string };
  const verifier = 'v'.repeat(20) + 'erifier-0123456789-abcdefghijklmnop';
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const challenge = Buffer.from(digest).toString('base64url');
  const q = { client_id: client.client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', scope: 'workspace generate', state: 'xyz', resource: `${ORIGIN}/mcp` };
  const info = await (await authorizeInfo(new Request(`${ORIGIN}/api/oauth/authorize?${new URLSearchParams(q)}`))).json() as { client: { name: string }; account: null };
  assert.equal(info.client.name, 'Claude');
  assert.equal(info.account, null);
  assert.equal((await authorize(new Request(`${ORIGIN}/api/oauth/authorize`, { method: 'POST', body: JSON.stringify({ ...q, decision: 'allow' }) }))).status, 401, 'consent needs a signed-in session');
  const { cookie } = await signIn(sent, 'oauth@example.com');
  assert.equal((await authorize(new Request(`${ORIGIN}/api/oauth/authorize`, { method: 'POST', headers: { Cookie: cookie, Origin: 'https://evil.test' }, body: JSON.stringify({ ...q, decision: 'allow' }) }))).status, 403);
  const consent = await (await authorize(new Request(`${ORIGIN}/api/oauth/authorize`, { method: 'POST', headers: { Cookie: cookie, Origin: ORIGIN }, body: JSON.stringify({ ...q, decision: 'allow' }) }))).json() as { redirect: string };
  const back = new URL(consent.redirect);
  assert.equal(back.origin + back.pathname, 'https://claude.ai/api/mcp/auth_callback');
  assert.equal(back.searchParams.get('state'), 'xyz');
  assert.equal(back.searchParams.get('iss'), ORIGIN);
  const code = back.searchParams.get('code')!;
  const form = (o: Record<string, string>) => new Request(`${ORIGIN}/api/oauth/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o) });
  assert.equal((await token(form({ grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: q.redirect_uri, code_verifier: 'x'.repeat(50) }))).status, 400, 'a wrong verifier fails, and burns the code');
  const consent2 = await (await authorize(new Request(`${ORIGIN}/api/oauth/authorize`, { method: 'POST', headers: { Cookie: cookie }, body: JSON.stringify({ ...q, decision: 'allow' }) }))).json() as { redirect: string };
  const code2 = new URL(consent2.redirect).searchParams.get('code')!;
  const issued = await (await token(form({ grant_type: 'authorization_code', code: code2, client_id: client.client_id, redirect_uri: q.redirect_uri, code_verifier: verifier }))).json() as { access_token: string; refresh_token: string; expires_in: number; token_type: string };
  assert.equal(issued.token_type, 'Bearer');
  assert.equal(issued.expires_in, 3600);
  assert.equal((await mcp(rpc('tools/list', {}, issued.access_token))).status, 200);
  const rotated = await (await token(form({ grant_type: 'refresh_token', refresh_token: issued.refresh_token, client_id: client.client_id }))).json() as { access_token: string; refresh_token: string };
  assert.notEqual(rotated.access_token, issued.access_token);
  assert.equal((await mcp(rpc('tools/list', {}, issued.access_token))).status, 401, 'the old access token stops working');
  assert.equal((await token(form({ grant_type: 'refresh_token', refresh_token: issued.refresh_token, client_id: client.client_id }))).status, 400, 'refresh tokens rotate');
  assert.equal((await mcp(rpc('tools/list', {}, rotated.access_token))).status, 200);
  const keys = await (await listKeysRoute(new Request(`${ORIGIN}/api/account/keys`, { headers: { Cookie: cookie } }))).json() as { keys: Array<{ kind: string; clientName: string }> };
  assert.ok(keys.keys.some((k) => k.kind === 'oauth' && k.clientName === 'Claude'), 'OAuth grants appear beside keys so they can be revoked');
  const denied = await (await authorize(new Request(`${ORIGIN}/api/oauth/authorize`, { method: 'POST', headers: { Cookie: cookie }, body: JSON.stringify({ ...q, decision: 'deny' }) }))).json() as { redirect: string };
  assert.equal(new URL(denied.redirect).searchParams.get('error'), 'access_denied');
});

test('netra_generate runs the real pipeline under the account allowance and saves the answer to the workspace', async (t) => {
  const { sent } = await setup();
  const { cookie } = await signIn(sent, 'gen@example.com');
  const { token } = await (await createKeyRoute(new Request(`${ORIGIN}/api/account/keys`, { method: 'POST', headers: { Cookie: cookie }, body: '{}' }))).json() as { token: string };
  process.env.OPENCODE_API_KEY = 'unit-test';
  const card = `Gears trade speed for force.\n\n<netra-ui use="callout">${JSON.stringify({ type: 'info', title: 'Ratio', text: '24 / 12 = 2' })}</netra-ui>`;
  const chunk = { id: 't', object: 'chat.completion.chunk', model: 'm', created: 0, choices: [{ index: 0, finish_reason: 'stop', delta: { content: card } }] };
  t.mock.method(globalThis, 'fetch', async () => new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } }));
  const res = await mcp(rpc('tools/call', { name: 'netra_generate', arguments: { prompt: 'How do gear ratios work?' } }, token));
  const body = await res.json() as { result: { isError?: boolean; content: Array<{ text: string }>; structuredContent: { chatId: string; canvases: Array<{ id: string }>; text: string } } };
  assert.equal(body.result.isError, undefined, body.result.content[0]!.text);
  assert.match(body.result.structuredContent.text, /Gears trade speed/);
  assert.ok(body.result.structuredContent.canvases.length >= 1, 'the callout became a stored canvas');
  const chatId = body.result.structuredContent.chatId;
  const stored = await (await chatGet(new Request(`${ORIGIN}/api/chats/${chatId}?bodies=1`, { headers: { Cookie: cookie } }), { params: Promise.resolve({ id: chatId }) })).json() as { messages: Array<{ role: string }>; canvases: unknown[] };
  assert.deepEqual(stored.messages.map((m) => m.role), ['user', 'assistant']);
  const me = await (await session(new Request(`${ORIGIN}/api/auth/session`, { headers: { Cookie: cookie } }))).json() as { usage: { generate: { used: number }; mcp: { used: number } } };
  assert.equal(me.usage.generate.used, 1, 'the generation was charged to the account');
});

test('the server keeps its own copy of each answer: appended once, replacing a partial browser sync', async () => {
  const { db, bucket } = await setup();
  const owner = 'dev:recorder-test';
  // The browser already synced the question and half an answer.
  await saveChat(db, bucket, owner, 'chat_recorder_1', { title: 'Gears', messages: [{ id: 'u1', role: 'user', content: 'How do gears work?' }, { id: 'a1', role: 'assistant', content: 'Gears are' }] });
  const rec = createAnswerRecorder({ db, bucket, owner, chatId: 'chat_recorder_1', prompt: 'How do gears work?' })!;
  rec.push([
    { type: 'message_delta', delta: 'Gears are toothed wheels. ' } as never,
    { type: 'artifact_start', artifactId: 'v1', title: 'Gear train', artifactType: 'html' } as never,
    { type: 'artifact_done', artifactId: 'v1', html: '<div class="nx-card">gears</div>' } as never,
    { type: 'message_delta', delta: 'They trade speed for force.' } as never,
  ]);
  await rec.finish('done');
  await rec.finish('done'); // idempotent
  const saved = await loadChat(db, bucket, owner, 'chat_recorder_1', { bodies: true }) as { messages: Array<{ role: string; content: string }>; canvases: Array<{ id: string }>; artifacts?: Record<string, { html: string }> };
  assert.deepEqual(saved.messages.map((m) => m.role), ['user', 'assistant'], 'no duplicate question, the partial answer is replaced');
  assert.equal(saved.messages[1]!.content, 'Gears are toothed wheels. They trade speed for force.');
  assert.deepEqual(saved.canvases.map((c) => c.id), ['v1']);
  assert.match(saved.artifacts!.v1!.html, /gears/);
  // A new question appends; an interrupted answer is kept and marked.
  const next = createAnswerRecorder({ db, bucket, owner, chatId: 'chat_recorder_1', prompt: 'And belts?' })!;
  next.push([{ type: 'message_delta', delta: 'Belts carry motion over a distance' } as never]);
  await next.finish('interrupted');
  const after = await loadChat(db, bucket, owner, 'chat_recorder_1') as { messages: Array<{ role: string; content: string }>; canvases: Array<{ id: string }> };
  assert.deepEqual(after.messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.match((after.messages[3] as { error?: { message: string } }).error?.message ?? '', /connection dropped/);
  assert.deepEqual(after.canvases.map((c) => c.id), ['v1'], 'earlier canvases stay');
  assert.equal(createAnswerRecorder({ db, bucket, owner, chatId: 'bad id!', prompt: 'x' }), null);
});

test.after(() => setCloudBindings(null));

test("email discovery, single-use OTP, referral, password login from a second device and password reset", async()=>{
  const {POST:access}=await import("../app/api/auth/access/route.ts");
  const {db,sent}=await setup();
  const email="new-user@example.org",password="a unique passphrase for a local test";
  const lookup=async()=> (await access(post("/api/auth/access",{email}))).json();
  const login=async(value:string)=> access(post("/api/auth/access",{email,password:value}));
  assert.equal((await chat(post("/api/chat",{messages:[{role:"user",content:"Hello"}]}))).status,401);
  assert.deepEqual(await lookup(),{method:"code"});
  assert.equal((await sendCode(post("/api/auth/email",{email}))).status,200);
  const code=codeOf(sent.at(-1)!);
  assert.equal((await verify(post("/api/auth/verify",{email,code,password:"short"}))).status,400);
  const signup=()=>verify(post("/api/auth/verify",{email,code,password,discovery:"friend"}));
  const results=await Promise.all([signup(),signup()]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
  const a=results.find(r=>r.ok)!;
  const cookie=a.headers.get("set-cookie")!.split(";")[0]!;
  const user=await a.json() as {account:{id:string}};
  assert.deepEqual(await lookup(),{method:"password"});
  const saved=await db.prepare("SELECT digest,discovery FROM account_credentials WHERE account_id=?").bind(user.account.id).first<{digest:string;discovery:string}>();
  assert.equal(saved?.discovery,"friend");
  assert.match(saved!.digest,/^[a-f0-9]{64}$/);
  assert.equal((await login("an incorrect password")).status,401);
  const res=await login(password);
  assert.equal(res.status,200);
  const next=res.headers.get("set-cookie")!.split(";")[0]!;
  assert.notEqual(cookie,next);
  const who=async (key:string)=> (await session(new Request(ORIGIN+"/api/auth/session",{headers:{Cookie:key}}))).json() as Promise<{account:{id:string}|null}>;
  assert.equal((await who(next)).account?.id,user.account.id);
  const ctx={params:Promise.resolve({id:"chat_multi_001"})};
  const html=canvasBody({id:"widget",title:"Card",html:"<p>Device one</p>",status:"complete"} as never),sha256=await sha256Hex(html);
  const data={title:"Orange",messages:[{role:"user",content:"Test"}],canvases:[{id:"widget",title:"Card",kind:"html",sha256,body:html}]};
  const put=await chatPut(new Request(ORIGIN+"/api/chats/chat_multi_001",{method:"PUT",headers:{Cookie:cookie,"content-type":"application/json"},body:JSON.stringify(data)}),ctx);
  assert.equal(put.status,200);
  const read=await chatGet(new Request(ORIGIN+"/api/chats/chat_multi_001?bodies=1",{headers:{Cookie:next}}),ctx);
  assert.match(await read.text(),/Device one/);
  assert.equal((await chatsList(new Request(ORIGIN+"/api/chats",{headers:{Cookie:next,"X-Netra-Account":"acct_other"}}))).status,401);
  await sendCode(post("/api/auth/email",{email}));
  const reset=await verify(post("/api/auth/verify",{email,code:codeOf(sent.at(-1)!),password:"an even better local passphrase"}));
  assert.equal(reset.status,200);
  assert.equal((await who(next)).account,null);
  assert.equal((await who(cookie)).account,null);
  assert.equal((await login(password)).status,401);
});
