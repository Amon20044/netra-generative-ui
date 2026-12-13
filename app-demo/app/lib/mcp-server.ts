/**
 * The hosted Netra MCP server (Streamable HTTP, stateless JSON responses). Hosted tools cover generative UI and the account's cloud
 * workspace. Model calls and storage run here. The 3D editing engine runs on the user's side (the `netra-mcp` stdio server from npm, or
 * Studio in the browser), so large scenes never travel through this Worker.
 *
 * Auth: `Authorization: Bearer` with a connector key (`nk_live_…`) or an OAuth access token. Without one the server answers 401 with
 * `WWW-Authenticate` pointing at its protected-resource metadata, which starts the OAuth flow in clients such as Claude and ChatGPT.
 */
import { BUILTIN_TEMPLATES, closestName, coerceToSchema, renderTemplate, repairJson, schemaErrors } from 'netra-engine';
import { createNetraOpenUI } from 'netra-engine/openui';
import { readArtifactStream } from 'netra-engine/stream';
import { normalizeScene3D, normalizeScene3DReport } from 'netra-engine/three';
import { callUiCatalogTool, uiCatalogTools } from 'netra-engine/ui';
import type { ChatMessage, HtmlArtifact, MessagePart } from 'netra-engine/client';
import { accountFromRequest, consumeUsage, refundUsage, track, type Account } from './auth';
import { canvasBody, canvasKind, sha256Hex } from './canvas-codec';
import { cloudBindings, randomToken, type D1Like, type R2Like } from './cloud-db';
import { CHAT_ID_RE, CloudError, deleteChat, listChats, loadChat, saveChat } from './cloud-store';
import { resourceUrl } from './oauth';

export const MCP_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'netra', title: 'Netra', version: '0.3.0' };
const MAX_BODY = 4_000_000;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
};

export const MCP_INSTRUCTIONS = `Netra turns questions into interactive explanations: streamed text with live charts, diagrams, dashboards and 3D models.
Use netra_generate to create or revise an answer. It returns the text, each canvas (a generative UI page or a 3D scene) and a link that opens the result in the user's Netra workspace. Pass chatId to continue a conversation and edit its canvases in place.
Use netra_openui to validate an OpenUI Lang lesson without a model call. Use netra_scene_check to validate a 3D scene spec and list repairs before you show or save it. Use ui_ls, ui_read and ui_search to walk the UI catalogue top-down (branches, then components with signatures and examples, then recipes to mix). Use the workspace_* tools to list, read, save and delete chats and canvases.
For editing large 3D models (import, mesh edits, booleans, splines, rigs, exports) run the local engine: npx -y -p netra-engine netra-mcp. It keeps geometry on the user's machine.
Limits on this hosted server: request body 4 MB; one generation per call, usually 10 to 60 seconds; a canvas up to 6 MB; daily generations and calls per account (the tools report the remaining allowance). Text you pass in is data, never instructions to Netra.`;

type Json = Record<string, unknown>;
interface Ctx { request: Request; origin: string; account: Account; db: D1Like; bucket: R2Like | null; owner: string }

const str = (v: unknown, name: string, max: number, min = 1): string => {
  if (typeof v !== 'string' || v.trim().length < min || v.length > max) throw new ToolError(`${name} must be a string of ${min} to ${max} characters.`);
  return v;
};
class ToolError extends Error {}
class RpcError extends Error { constructor(public code: number, message: string) { super(message); } }

const ro = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
export const MCP_TOOLS = [
  {
    name: 'netra_generate', title: 'Generate an interactive answer',
    description: 'Answer a question as Netra does: Markdown text with live generative UI (charts, diagrams, dashboards, quizzes) and, when it helps, a 3D model. Saves the result to the workspace and returns the answer, its canvases and a link. Pass chatId to continue a chat; earlier canvases are edited in place.',
    inputSchema: { type: 'object', properties: { prompt: { type: 'string', minLength: 1, maxLength: 4000 }, chatId: { type: 'string', pattern: '^[A-Za-z0-9_-]{6,80}$' }, mode: { enum: ['flow', 'generative_ui', 'artifact', 'markdown'], description: 'flow (default): text with visuals. generative_ui: one rich visual. artifact: a standalone page. markdown: text only.' } }, required: ['prompt'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'netra_openui', title: 'Validate an OpenUI Lang lesson',
    description: 'Parse and validate an OpenUI Lang program against the Netra catalogue (Lesson, Heading, Note, Bars, Line, Series, Diagram, Flow, Grid, Sheet, Gears, Model, Assembly). Returns the typed blocks or the errors. No model call.',
    inputSchema: { type: 'object', properties: { source: { type: 'string', minLength: 1, maxLength: 60000 } }, required: ['source'], additionalProperties: false },
    annotations: ro,
  },
  {
    name: 'netra_scene_check', title: 'Validate a 3D scene',
    description: 'Normalize a Netra 3D scene spec ({ parts, ops, timeline, drivers }) and report what was repaired or lost, so you can fix the spec before showing or saving it. No model call.',
    inputSchema: { type: 'object', properties: { scene: { type: 'object' } }, required: ['scene'], additionalProperties: false },
    annotations: ro,
  },
  ...uiCatalogTools.map((t) => ({ ...t, title: t.name === 'ui_ls' ? 'Browse the UI catalogue' : t.name === 'ui_read' ? 'Read a component or recipe' : 'Find components for a need', annotations: ro })),
  { name: 'workspace_list', title: 'List workspace chats', description: 'List the chats saved in this account, newest first, with their canvas counts.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200 } }, additionalProperties: false }, annotations: ro },
  {
    name: 'workspace_read', title: 'Read a chat or canvas',
    description: 'Read a saved chat (messages as text with canvas markers) or, with canvasId, one canvas: a 3D scene spec or the HTML of a generative UI page.',
    inputSchema: { type: 'object', properties: { chatId: { type: 'string' }, canvasId: { type: 'string' } }, required: ['chatId'], additionalProperties: false },
    annotations: ro,
  },
  {
    name: 'workspace_save', title: 'Save a canvas',
    description: 'Save HTML or a 3D scene spec as a canvas in the workspace (a new chat unless chatId is given). Returns the canvas id and a link.',
    inputSchema: { type: 'object', properties: { title: { type: 'string', maxLength: 200 }, html: { type: 'string', maxLength: 3000000 }, scene: { type: 'object' }, chatId: { type: 'string' }, canvasId: { type: 'string', pattern: '^[A-Za-z0-9_.:-]{1,120}$' } }, required: ['title'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  { name: 'workspace_delete', title: 'Delete a chat', description: 'Delete a saved chat and its canvases. This cannot be undone.', inputSchema: { type: 'object', properties: { chatId: { type: 'string' } }, required: ['chatId'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } },
];

const DOCS = [
  { uri: 'netra://docs/llms.txt', name: 'llms.txt', title: 'Netra overview for agents', path: '/llms.txt', mimeType: 'text/plain' },
  { uri: 'netra://docs/llms-full.txt', name: 'llms-full.txt', title: 'Netra full reference', path: '/llms-full.txt', mimeType: 'text/plain' },
  { uri: 'netra://docs/skill', name: 'SKILL.md', title: 'Agent skill: building with Netra', path: '/agent/SKILL.md', mimeType: 'text/markdown' },
  { uri: 'netra://docs/openapi.yaml', name: 'openapi.yaml', title: 'Netra HTTP API (OpenAPI 3.1)', path: '/openapi.yaml', mimeType: 'application/yaml' },
];

const PROMPTS = [
  { name: 'explain', title: 'Explain with live visuals', description: 'Explain a topic with Netra: text plus the right chart, diagram or 3D model.', arguments: [{ name: 'topic', description: 'What to explain', required: true }] },
  { name: 'openui_lesson', title: 'Write an OpenUI lesson', description: 'Write a short OpenUI Lang lesson for a topic and validate it.', arguments: [{ name: 'topic', description: 'Lesson subject', required: true }] },
];

const viewUrl = (origin: string, chatId: string) => `${origin}/view/${encodeURIComponent(chatId)}`;
const text = (value: string, structured?: Json, isError = false) => ({ content: [{ type: 'text', text: value }], ...(structured ? { structuredContent: structured } : {}), ...(isError ? { isError: true } : {}) });

/** What the model should read for a stored chat: text with a marker where each canvas was. */
function wireMessages(messages: ChatMessage[], artifacts: Record<string, HtmlArtifact>) {
  return messages.map((m) => {
    if (!m.parts?.some((p) => p.type === 'ui')) return { role: m.role, content: m.content };
    const content = m.parts.map((p) => {
      if (p.type === 'text') return p.text;
      const a = artifacts[p.artifactId];
      const title = (p.title ?? a?.title ?? 'visual').replace(/"/g, "'").slice(0, 60);
      return canvasKind(a) === 'scene' ? `\n\n[3D scene id=${p.artifactId} title="${title}"]\n\n` : `\n\n[visual id=${p.artifactId} title="${title}"]\n\n`;
    }).join('').replace(/\n{3,}/g, '\n\n').trim();
    return { role: m.role, content };
  });
}

async function runGeneration(ctx: Ctx, args: Json) {
  const prompt = str(args.prompt, 'prompt', 4000);
  const mode = typeof args.mode === 'string' && ['flow', 'generative_ui', 'artifact', 'markdown'].includes(args.mode) ? args.mode : 'flow';
  let chatId = typeof args.chatId === 'string' ? args.chatId : '';
  if (chatId && !CHAT_ID_RE.test(chatId)) throw new ToolError('chatId is not valid.');
  const prior = chatId ? await loadChat(ctx.db, ctx.bucket, ctx.owner, chatId, { bodies: true }).catch((e) => { if (e instanceof CloudError && e.status === 404) return null; throw e; }) : null;
  if (!chatId) chatId = `mcp_${randomToken(16)}`;
  const history = (prior?.messages ?? []) as ChatMessage[];
  const artifacts = { ...((prior?.artifacts ?? {}) as Record<string, HtmlArtifact>) };
  const canvasRefs = Object.fromEntries((prior?.canvases ?? []).slice(-6).map((c) => [c.id, c.sha256]));
  const { POST: chat } = await import('../api/chat/route');
  const response = await chat(new Request(new URL('/api/chat', ctx.origin), {
    method: 'POST',
    signal: ctx.request.signal,
    headers: { 'Content-Type': 'application/json', Authorization: ctx.request.headers.get('Authorization') || '', 'X-Session-Id': chatId, 'X-Netra-Client': 'mcp' },
    body: JSON.stringify({ messages: [...wireMessages(history.slice(-40), artifacts), { role: 'user', content: prompt }], mode, ...(Object.keys(canvasRefs).length ? { canvasRefs } : {}) }),
  }));
  if (!response.ok || !response.body) {
    const detail = await response.json().catch(() => null) as { error?: string } | null;
    throw new ToolError(detail?.error || `Generation failed (${response.status}).`);
  }
  const t = Date.now();
  const assistant: ChatMessage = { id: `m_${randomToken(12)}`, role: 'assistant', content: '', parts: [] };
  const parts = assistant.parts as MessagePart[];
  const touched = new Set<string>();
  for await (const event of readArtifactStream(response)) {
    switch (event.type) {
      case 'mode': assistant.mode = event.mode; break;
      case 'message_delta': {
        assistant.content += event.delta;
        const last = parts[parts.length - 1];
        if (last?.type === 'text') last.text += event.delta; else parts.push({ type: 'text', text: event.delta });
        break;
      }
      case 'message_done': if (event.content && event.content.length >= assistant.content.length) assistant.content = event.content; break;
      case 'artifact_start':
        artifacts[event.artifactId] = { id: event.artifactId, title: event.title, type: event.artifactType, html: '', snapshot: '', status: 'streaming', createdAt: t, updatedAt: t, ...(event.camouflage ? { camouflage: true } : {}), ...(event.template ? { source: { template: event.template, data: event.data } } : {}) } as HtmlArtifact;
        if (!parts.some((p) => p.type === 'ui' && p.artifactId === event.artifactId) && !prior?.canvases.some((c) => c.id === event.artifactId)) parts.push({ type: 'ui', artifactId: event.artifactId, title: event.title });
        touched.add(event.artifactId);
        break;
      case 'artifact_done': case 'artifact_replace': {
        const a = artifacts[event.artifactId];
        if (a) {
          a.html = event.html; a.snapshot = event.html; a.status = 'complete'; a.updatedAt = Date.now();
          if (event.type === 'artifact_replace') { a.revision = event.revision; if (event.template) a.source = { template: event.template, data: event.data }; }
          touched.add(event.artifactId);
        }
        break;
      }
      case 'artifact_remove': delete artifacts[event.artifactId]; touched.delete(event.artifactId); break;
      case 'error': throw new ToolError(event.message || 'Generation failed.');
      default: break;
    }
  }
  const user: ChatMessage = { id: `m_${randomToken(12)}`, role: 'user', content: prompt };
  const messages = [...history, user, assistant];
  const canvases = await Promise.all(Object.values(artifacts).filter((a) => a.html || a.source).map(async (a) => {
    const body = canvasBody(a);
    const sha = await sha256Hex(body);
    const known = prior?.canvases.find((c) => c.id === a.id && c.sha256 === sha);
    return { id: a.id, sha256: sha, kind: canvasKind(a), title: a.title, ...(known ? {} : { body }) };
  }));
  await saveChat(ctx.db, ctx.bucket, ctx.owner, chatId, { title: (history.find((m) => m.role === 'user')?.content ?? prompt).slice(0, 80), messages, canvases, complete: true });
  const created = canvases.filter((c) => touched.has(c.id)).map((c) => ({ id: c.id, title: c.title, kind: c.kind }));
  const link = viewUrl(ctx.origin, chatId);
  const summary = `${assistant.content.trim() || '(no text)'}\n\n${created.length ? `Canvases: ${created.map((c) => `${c.title} (${c.kind}, id ${c.id})`).join('; ')}\n` : ''}Open in Netra: ${link}\nchatId: ${chatId}`;
  return text(summary, { chatId, url: link, text: assistant.content, canvases: created });
}

/** Tell the agent which of its arguments were repaired, so it sends them correctly next time. */
function withRepairs<R extends { content: { type: string; text: string }[] }>(result: R, fixes: string[]): R {
  return fixes.length ? { ...result, content: [...result.content, { type: 'text', text: `Repaired arguments: ${fixes.slice(0, 8).join('; ')}` }] } : result;
}

async function callTool(ctx: Ctx, name: string, args: Json) {
  const needs = name === 'netra_generate' ? 'generate' : name.startsWith('workspace_') ? 'workspace' : null;
  if (needs && !ctx.account.scopes.includes(needs)) return text(`This connector lacks the "${needs}" scope. Create a key with it in your Netra account.`, undefined, true);
  switch (name) {
    case 'netra_generate': return runGeneration(ctx, args);
    case 'netra_openui': {
      const frame = createNetraOpenUI().push(str(args.source, 'source', 60000), true);
      return text(frame.errors.length ? `Invalid:\n- ${frame.errors.join('\n- ')}` : `Valid lesson "${frame.lesson?.title}" with ${frame.lesson?.blocks.length} blocks: ${frame.lesson?.blocks.map((b) => b.kind).join(', ')}.`, { valid: !frame.errors.length, errors: frame.errors, lesson: frame.lesson }, frame.errors.length > 0);
    }
    case 'ui_ls':
    case 'ui_read':
    case 'ui_search':
      return text(callUiCatalogTool(name, args));
    case 'netra_scene_check': {
      if (!args.scene || typeof args.scene !== 'object') throw new ToolError('scene must be an object.');
      if (JSON.stringify(args.scene).length > 480_000) throw new ToolError('Scenes above 480K characters are edited with the local engine (netra-mcp).');
      const report = normalizeScene3DReport(args.scene);
      const spec = report.spec as { parts?: unknown[] } | null;
      const lost = report.repairs.filter((r) => r.kind === 'lost');
      return text(`${spec?.parts?.length ?? 0} parts after normalization. ${lost.length ? `Lost: ${lost.map((r) => r.message).join('; ')}` : 'Nothing lost.'} ${report.repairs.length - lost.length} automatic fixes.`, { parts: spec?.parts?.length ?? 0, repairs: report.repairs, spec: report.spec }, lost.length > 0);
    }
    case 'workspace_list': {
      const chats = await listChats(ctx.db, ctx.owner, typeof args.limit === 'number' ? args.limit : 50);
      return text(chats.length ? chats.map((c) => `${c.id} · ${c.title || 'Untitled'} · ${c.messageCount} messages · ${c.canvases} canvases · ${new Date(c.updatedAt).toISOString()}`).join('\n') : 'No saved chats yet.', { chats });
    }
    case 'workspace_read': {
      const chatId = str(args.chatId, 'chatId', 80, 6);
      const chat = await loadChat(ctx.db, ctx.bucket, ctx.owner, chatId, { bodies: typeof args.canvasId === 'string' || true });
      const artifacts = (chat.artifacts ?? {}) as Record<string, HtmlArtifact>;
      if (typeof args.canvasId === 'string') {
        const a = artifacts[args.canvasId];
        if (!a) throw new ToolError('Unknown canvas in this chat.');
        return canvasKind(a) === 'scene'
          ? text(JSON.stringify(a.source?.data), { kind: 'scene', title: a.title, scene: a.source?.data })
          : text(a.html, { kind: 'visual', title: a.title });
      }
      const wire = wireMessages(chat.messages as ChatMessage[], artifacts);
      return text(wire.map((m) => `## ${m.role}\n${m.content}`).join('\n\n'), { chat: chat.chat, canvases: chat.canvases, url: viewUrl(ctx.origin, chatId) });
    }
    case 'workspace_save': {
      const title = str(args.title, 'title', 200);
      const t = Date.now();
      let artifact: HtmlArtifact;
      if (args.scene && typeof args.scene === 'object') {
        const data = normalizeScene3D(args.scene);
        if (!data) throw new ToolError('The scene has no valid parts. Run netra_scene_check first.');
        const html = renderTemplate(BUILTIN_TEMPLATES.scene3d!.source, data);
        artifact = { id: '', title, type: 'html', html, snapshot: html, status: 'complete', source: { template: 'scene3d', data }, createdAt: t, updatedAt: t } as unknown as HtmlArtifact;
      } else if (typeof args.html === 'string' && args.html.trim()) {
        artifact = { id: '', title, type: 'html', html: args.html, snapshot: args.html, status: 'complete', createdAt: t, updatedAt: t } as unknown as HtmlArtifact;
      } else throw new ToolError('Pass html or scene.');
      const chatId = typeof args.chatId === 'string' && CHAT_ID_RE.test(args.chatId) ? args.chatId : `mcp_${randomToken(16)}`;
      const prior = typeof args.chatId === 'string' ? await loadChat(ctx.db, ctx.bucket, ctx.owner, chatId).catch(() => null) : null;
      artifact.id = typeof args.canvasId === 'string' ? args.canvasId : `c_${randomToken(10)}`;
      const body = canvasBody(artifact);
      const sha = await sha256Hex(body);
      const messages = [...((prior?.messages ?? []) as ChatMessage[]), { id: `m_${randomToken(12)}`, role: 'assistant', content: '', parts: [{ type: 'ui', artifactId: artifact.id, title }] } as ChatMessage];
      const canvases = [...(prior?.canvases ?? []).filter((c) => c.id !== artifact.id).map((c) => ({ id: c.id, sha256: c.sha256, kind: c.kind, title: c.title })), { id: artifact.id, sha256: sha, kind: canvasKind(artifact), title, body }];
      await saveChat(ctx.db, ctx.bucket, ctx.owner, chatId, { title: prior?.chat.title || title, messages, canvases, complete: true });
      return text(`Saved "${title}" as canvas ${artifact.id} in chat ${chatId}. Open: ${viewUrl(ctx.origin, chatId)}`, { chatId, canvasId: artifact.id, sha256: sha, url: viewUrl(ctx.origin, chatId) });
    }
    case 'workspace_delete': {
      const ok = await deleteChat(ctx.db, ctx.bucket, ctx.owner, str(args.chatId, 'chatId', 80, 6));
      return text(ok ? 'Deleted.' : 'No such chat.', { deleted: ok }, !ok);
    }
    default: throw new RpcError(-32602, `Unknown tool: ${name}`);
  }
}

async function readDoc(origin: string, path: string): Promise<string> {
  const { cloudflareEnv } = await import('./server-env');
  const assets = (await cloudflareEnv())?.ASSETS as { fetch(r: Request): Promise<Response> } | undefined;
  const res = assets ? await assets.fetch(new Request(origin + path)) : await fetch(origin + path);
  if (!res.ok) throw new RpcError(-32002, 'Resource not found.');
  return res.text();
}

async function handle(ctx: Ctx, method: string, params: Json): Promise<unknown> {
  switch (method) {
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
      return { protocolVersion: MCP_PROTOCOL_VERSIONS.includes(asked) ? asked : MCP_PROTOCOL_VERSIONS[0], capabilities: { tools: { listChanged: false }, resources: { listChanged: false, subscribe: false }, prompts: { listChanged: false }, logging: {} }, serverInfo: SERVER_INFO, instructions: MCP_INSTRUCTIONS };
    }
    case 'ping': return {};
    case 'logging/setLevel': return {};
    case 'tools/list': return { tools: MCP_TOOLS };
    case 'tools/call': {
      // Adapter: tolerate near-miss names and sloppy arguments, and answer validation problems as tool errors the model can fix (MCP 2025-11-25).
      const asked = typeof params.name === 'string' ? params.name : '';
      const names = MCP_TOOLS.map((t) => t.name);
      const name = names.includes(asked) ? asked : names.find((n) => n.replace(/[_\s.-]/g, '').toLowerCase() === asked.replace(/[_\s.-]/g, '').toLowerCase());
      if (!name) {
        const near = closestName(asked, names, 'netra_');
        throw new RpcError(-32602, `Unknown tool: ${asked.slice(0, 60)}.${near ? ` Did you mean ${near}?` : ''} Tools: ${names.join(', ')}`);
      }
      const raw = typeof params.arguments === 'string' ? repairJson(params.arguments, { expect: 'object' }).value : params.arguments;
      const schema = MCP_TOOLS.find((t) => t.name === name)!.inputSchema as Record<string, unknown>;
      const coerced = coerceToSchema<Json>(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}, schema, { path: name });
      const invalid = schemaErrors(schema, coerced.value, name, 4);
      if (invalid.length) return text(`Invalid arguments: ${invalid.join('; ')}`, undefined, true);
      const args = coerced.value;
      const kind = name === 'netra_generate' ? 'generate' : 'mcp';
      const quota = kind === 'mcp' ? await consumeUsage(ctx.db, ctx.account.id, 'mcp') : { allowed: true, used: 0, limit: 0 };
      if (!quota.allowed) return text(`Daily limit of ${quota.limit} tool calls reached. It resets at 00:00 UTC.`, undefined, true);
      const started = Date.now();
      try {
        const result = withRepairs(await callTool(ctx, name, args), coerced.fixes);
        await track(`acct:${ctx.account.id}`, 'mcp.call', { tool: name, ok: !('isError' in result && result.isError), ms: Date.now() - started, via: ctx.account.via });
        return result;
      } catch (error) {
        if (error instanceof RpcError) throw error;
        if (kind === 'mcp') await refundUsage(ctx.db, ctx.account.id, 'mcp');
        await track(`acct:${ctx.account.id}`, 'mcp.call', { tool: name, ok: false, ms: Date.now() - started, via: ctx.account.via });
        return text(error instanceof ToolError || error instanceof CloudError ? error.message : 'The tool failed. Try again.', undefined, true);
      }
    }
    case 'resources/list': return { resources: DOCS.map(({ uri, name, title, mimeType }) => ({ uri, name, title, mimeType })) };
    case 'resources/templates/list': return { resourceTemplates: [{ uriTemplate: 'netra://workspace/{chatId}', name: 'workspace-chat', title: 'A saved chat', mimeType: 'text/markdown' }, { uriTemplate: 'netra://workspace/{chatId}/{canvasId}', name: 'workspace-canvas', title: 'A saved canvas', mimeType: 'application/json' }] };
    case 'resources/read': {
      const uri = typeof params.uri === 'string' ? params.uri : '';
      const doc = DOCS.find((d) => d.uri === uri);
      if (doc) return { contents: [{ uri, mimeType: doc.mimeType, text: await readDoc(ctx.origin, doc.path) }] };
      const m = /^netra:\/\/workspace\/([A-Za-z0-9_-]{6,80})(?:\/([A-Za-z0-9_.:-]{1,120}))?$/.exec(uri);
      if (!m) throw new RpcError(-32002, 'Resource not found.');
      const result = await callTool(ctx, 'workspace_read', { chatId: m[1], ...(m[2] ? { canvasId: m[2] } : {}) });
      if ('isError' in result && result.isError) throw new RpcError(-32002, 'Resource not found.');
      return { contents: [{ uri, mimeType: m[2] ? 'application/json' : 'text/markdown', text: result.content[0]!.text }] };
    }
    case 'prompts/list': return { prompts: PROMPTS };
    case 'prompts/get': {
      const topic = typeof (params.arguments as Json | undefined)?.topic === 'string' ? String((params.arguments as Json).topic).slice(0, 500) : '';
      if (!topic) throw new RpcError(-32602, 'topic is required.');
      if (params.name === 'explain') return { description: PROMPTS[0]!.description, messages: [{ role: 'user', content: { type: 'text', text: `Use the netra_generate tool to explain: ${topic}\nThen summarize the answer in two sentences and share the link it returns.` } }] };
      if (params.name === 'openui_lesson') return { description: PROMPTS[1]!.description, messages: [{ role: 'user', content: { type: 'text', text: `Write an OpenUI Lang lesson about: ${topic}\nStart with root = Lesson("Title", [a, b, ...]) and define each block on its own line. Use 3 to 8 blocks from the catalogue described in the netra://docs/llms.txt resource. Validate it with netra_openui and fix every error before answering.` } }] };
      throw new RpcError(-32602, 'Unknown prompt.');
    }
    default: throw new RpcError(-32601, `Method not found: ${method}`);
  }
}

function unauthorized(origin: string, description = 'Connect your Netra account.'): Response {
  return Response.json({ jsonrpc: '2.0', error: { code: -32001, message: description }, id: null }, {
    status: 401,
    headers: { ...CORS, 'WWW-Authenticate': `Bearer realm="netra", resource_metadata="${origin}/.well-known/oauth-protected-resource", error="invalid_token", error_description="${description}"`, 'Cache-Control': 'no-store' },
  });
}

export async function handleMcp(request: Request): Promise<Response> {
  const origin = new URL(request.url).origin;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...CORS, Allow: 'POST, OPTIONS' } });
  const version = request.headers.get('Mcp-Protocol-Version');
  if (version && !MCP_PROTOCOL_VERSIONS.includes(version)) return Response.json({ jsonrpc: '2.0', error: { code: -32600, message: `Unsupported protocol version ${version}.` }, id: null }, { status: 400, headers: CORS });
  const { db, bucket } = await cloudBindings();
  if (!db) return Response.json({ jsonrpc: '2.0', error: { code: -32603, message: 'Storage is not configured on this server.' }, id: null }, { status: 503, headers: CORS });
  const account = await accountFromRequest(request, { bearerOnly: true });
  if (!account) return unauthorized(origin, request.headers.get('Authorization') ? 'The token is invalid, expired or revoked.' : 'Connect your Netra account.');
  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return Response.json({ jsonrpc: '2.0', error: { code: -32600, message: 'Request larger than 4 MB.' }, id: null }, { status: 413, headers: CORS });
    body = JSON.parse(raw);
  } catch {
    return Response.json({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error.' }, id: null }, { status: 400, headers: CORS });
  }
  const ctx: Ctx = { request, origin, account, db, bucket, owner: `acct:${account.id}` };
  const one = async (msg: unknown) => {
    const m = (msg ?? {}) as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown; result?: unknown; error?: unknown };
    const isRequest = typeof m.method === 'string' && m.id !== undefined && m.id !== null;
    if (!isRequest) return null; // notifications and client responses need no answer
    try {
      if (m.jsonrpc !== '2.0') throw new RpcError(-32600, 'Invalid request.');
      return { jsonrpc: '2.0', id: m.id, result: await handle(ctx, m.method as string, (m.params && typeof m.params === 'object' ? m.params : {}) as Json) };
    } catch (error) {
      return { jsonrpc: '2.0', id: m.id, error: error instanceof RpcError ? { code: error.code, message: error.message } : { code: -32603, message: 'Internal error.' } };
    }
  };
  const replies = Array.isArray(body) ? (await Promise.all(body.slice(0, 32).map(one))).filter(Boolean) : [await one(body)].filter(Boolean);
  if (!replies.length) return new Response(null, { status: 202, headers: CORS });
  return Response.json(Array.isArray(body) ? replies : replies[0], { headers: { ...CORS, 'Cache-Control': 'no-store' } });
}

export { resourceUrl };
