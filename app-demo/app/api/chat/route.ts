import { localModel } from '../../lib/local-codex';
import { createAnswerRecorder } from '../../lib/answer-store';
import { backgroundTask } from '../../lib/server-env';
import { MODULE_PRESETS } from 'netra-engine/agent';
import { languageModel, modelCallSettings, newMeter, type UsageMeter } from '../../lib/providers';
import { rateLimitHeaders, resolveAccess, type Access } from '../../lib/access';
import { isStylePresetId, BUILTIN_TEMPLATE_IDS } from 'netra-engine';
import { SseDecoder } from 'netra-engine/stream';
import { readJsonLimited, RequestError } from '../../lib/http';
import { CircuitBreaker, createArtifactStreamResponse, HUMAN_VOICE, modelerAgent } from 'netra-engine/server';
import { agent, visitorModules } from '../../lib/agent';
import { researchSearch } from '../../lib/research';
import { decisionPlanner } from '../../lib/intent-engine';
import { generateText, streamText } from 'ai';
import type { CoreMessage, GenerateText, GenerateTextStream } from 'netra-engine/server';
import { SITE_THEME } from '../../lib/theme';
import { asksAboutStore, executeStoreQuery, storeQueryFor } from '../../lib/graphql-demo';
import { prepareAttachments } from '../../lib/attachments-server';
import { canSeeImages, tierOf } from '../../lib/models';
import { ownerFor, track } from '../../lib/auth';
import { cloudBindings } from '../../lib/cloud-db';
import { CLOUD_LIMITS, resolveCanvasRefs } from '../../lib/cloud-store';

export const dynamic = 'force-dynamic';

interface ChatRequestBody {
  messages: CoreMessage[];
  scenes?: Record<string, unknown>;
  /** Generative UI already in this chat, by id ({ title, html }): edited in place with exact edits. */
  visualSources?: Record<string, unknown>;
  /** Per-request overrides sent by starter prompts (see netra-engine STARTER_PROMPTS). */
  mode?: 'flow' | 'auto' | 'markdown' | 'artifact' | 'generative_ui';
  game?: boolean;
  allowVideoEmbeds?: boolean;
  allowModuleImports?: boolean;
  allowForms?: boolean;
  /** One of the built-in style presets. Unknown ids are ignored. */
  stylePreset?: string;
  /** Files attached to this message: images, document text, parsed data (see app/lib/attachments.ts). */
  attachments?: unknown[];
  /** A GraphQL query against the demo store; its result becomes the answer's data (dashboards from live data). */
  graphql?: string;
  /** Components this visitor's device saved from earlier answers ({ id: source }), offered for reuse. Bounded and re-sanitised on render. */
  templates?: unknown;
  /** Module switches for this answer only (repair, research, ...). Only known booleans count; see app/lib/agent.ts. */
  agent?: unknown;
  /** Canvases already stored in the cloud, by id → content sha256: loaded server-side instead of travelling inline (409 if unknown). */
  canvasRefs?: unknown;
}

/** Inline canvases (storage-bound, so generous): scenes 1.2M characters, generative UI sources 780K. */
const INLINE_SCENES_MAX = 1_200_000;
const INLINE_VISUALS_MAX = 780_000;

/** Keeps the shared key's per-request cost bounded. */
const SHARED_MAX_INPUT_CHARS = 80_000;
/** Highest output each family reliably accepts (probed: DeepSeek takes 393,216). Long generated UIs are never cut off by our cap. */
function maxOutputFor(modelId: string): number {
  return /^deepseek/i.test(modelId) ? 131_072 : 32_768;
}

type VercelLanguageModel = Parameters<typeof streamText>[0]['model'];

export async function POST(req: Request) {
  let body: ChatRequestBody;
  try {
    body = await readJsonLimited(req, 32_000_000) as ChatRequestBody;
    if (!body || !Array.isArray(body.messages) || body.messages.length > 100 || !body.messages.length || body.messages.some(m => !m || !['user', 'assistant', 'system'].includes(m.role) || typeof m.content !== 'string')) {
      throw new RequestError('Send a valid conversation.');
    }
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Invalid request.' }, { status: 400 });
  }
  const { mode, game, allowVideoEmbeds, allowModuleImports, allowForms } = body;
  const messages = body.messages;
  // 3D scenes already in this chat, by id (the client sends them beside the messages so they can be edited in place without the model re-reading the JSON).
  let scenes = body.scenes && typeof body.scenes === 'object' && !Array.isArray(body.scenes) && JSON.stringify(body.scenes).length <= INLINE_SCENES_MAX ? body.scenes : undefined;
  let visualSources = body.visualSources && typeof body.visualSources === 'object' && !Array.isArray(body.visualSources) && JSON.stringify(body.visualSources).length <= INLINE_VISUALS_MAX ? body.visualSources : undefined;
  // Canvases by pointer: loaded from R2 for their owner. Inline copies win (they are the client's newest). Unknown pointers get a 409 so
  // the client resends them inline once.
  const refs = body.canvasRefs && typeof body.canvasRefs === 'object' && !Array.isArray(body.canvasRefs) ? Object.fromEntries(Object.entries(body.canvasRefs as Record<string, unknown>).filter(([, v]) => typeof v === 'string').slice(0, CLOUD_LIMITS.refs)) as Record<string, string> : null;
  if (refs && Object.keys(refs).length) {
    const { db, bucket } = await cloudBindings();
    const owner = db ? await ownerFor(req) : null;
    const resolved = db && owner ? await resolveCanvasRefs(db, bucket, owner, refs) : { scenes: {}, visualSources: {}, missing: Object.keys(refs) };
    if (resolved.missing.length) return Response.json({ error: 'Some canvases need to be sent again.', code: 'canvas_missing', ids: resolved.missing }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
    scenes = { ...resolved.scenes, ...(scenes ?? {}) };
    visualSources = { ...resolved.visualSources, ...(visualSources ?? {}) };
  }
  // Only an explicit pick restyles standalone artifacts; otherwise the model designs freely.
  const stylePreset = isStylePresetId(body.stylePreset) ? body.stylePreset : undefined;

  // Live data: a question about the store's numbers (or an explicit query) runs against the GraphQL endpoint, and the model builds the
  // dashboard from the result. It sees only the data's shape plus the headline figures; the engine copies the values into the UI.
  const lastUserContent = [...messages].reverse().find((m) => m.role === 'user')?.content;
  const lastUser = typeof lastUserContent === 'string' ? lastUserContent : '';
  // The user's own data always wins: with a data file attached, the demo store is never consulted (and file names never trigger it).
  const attachedData = Array.isArray(body.attachments) && body.attachments.some((a) => a && typeof a === 'object' && (a as { kind?: unknown }).kind === 'data');
  const question = lastUser.replace(/\n\n📎[^\n]*$/u, '');
  const graphqlQuery = typeof body.graphql === 'string' && body.graphql.trim() ? body.graphql.slice(0, 8_000) : !attachedData && asksAboutStore(question) ? storeQueryFor(question) : null;
  const live = graphqlQuery ? executeStoreQuery(graphqlQuery) : null;
  const graphqlData = live?.data ? { api: 'GraphQL /api/graphql', fetchedAt: new Date().toISOString(), ...live.data } : undefined;

  // Validate everything that does not cost money before spending a shared-allowance slot.
  const resolved = await resolveAccess(req);
  if (resolved instanceof Response) return resolved;
  const access: Access = resolved;
  void track(access.account ? `acct:${access.account}` : `sess:${access.sessionId.slice(0, 16)}`, 'chat.request', { mode: mode ?? 'flow', model: access.modelId, shared: access.shared, client: req.headers.get('X-Netra-Client') === 'mcp' ? 'mcp' : 'web', refs: refs ? Object.keys(refs).length : 0 });
  // Attachments: document text and data previews join the user's message; images go to models that can see; data becomes data.uploads.*.
  const files = prepareAttachments(body.attachments, { vision: canSeeImages(access.modelId, { provider: access.provider, allowUnknown: !access.shared }) });
  const uploads = Object.keys(files.uploads).length ? files.uploads : undefined;
  const data = graphqlData || uploads ? { ...(graphqlData ?? {}), ...(uploads ? { uploads } : {}) } : undefined;
  if (access.shared && messages.reduce((n, m) => n + String(m.content).length, 0) + files.chars > SHARED_MAX_INPUT_CHARS + 120_000) {
    await access.release();
    return Response.json({ error: 'That conversation is too long for the free model. Start a new chat or add your own API key.', code: 'too_long' }, { status: 413 });
  }
  const local = access.provider === 'local-codex';
  let aiModel: VercelLanguageModel;
  // Every model call of this turn (intent judge, writer, 3D modeler, review rounds) adds what it cost to one meter.
  const meter = newMeter();
  try {
    aiModel = local ? localModel() : languageModel(access.provider, access.apiKey, access.modelId, access.sessionId, { ...(access.baseURL ? { baseURL: access.baseURL } : {}), meter, fallback: access.shared });
  } catch (error) {
    await access.release();
    return Response.json({ error: error instanceof Error ? error.message : 'Invalid model settings.' }, { status: 400 });
  }
  // The run: a persisted, resumable event stream for this answer. The request's own signal ends it when the visitor leaves; the run's signal
  // also ends it on "Stop", and reaches every model call below.
  // When the server can save this answer itself (a web chat with an owner), it keeps writing after the visitor closes the tab: the run is
  // detached from the request, and the answer is checkpointed to the cloud chat every few seconds and saved in full when it ends. Stop
  // still works: the browser sends a cancel command to the run.
  const recorder = await answerRecorder(req, body);
  const run = agent.begin({ owner: access.sessionId, signal: recorder ? undefined : req.signal, detached: Boolean(recorder), overrides: local ? MODULE_PRESETS.fast : visitorModules(body.agent) });
  const signal = run.signal;
  const generateTextStream: GenerateTextStream = async (args) => {
    // Thinking: a fixed level from the picker wins; on Auto each call thinks as hard as its plan earned (instant for most answers,
    // longer for maths, algorithms, long questions and 3D models).
    const level = access.reasoning ?? args.effort;
    const think = level && level !== 'instant' ? level : undefined;
    const cap = local ? undefined : maxOutputFor(access.modelId);
    const once = (messages: unknown, budget: number | undefined) => {
      let streamError: unknown = null;
      const result = streamText({
        // Retries live in the transport (see providers.ts); the SDK must not multiply them.
        maxRetries: 0,
        ...(local ? {} : modelCallSettings(access.provider, access.modelId, args.temperature, think)),
        ...(budget ? { maxOutputTokens: budget } : {}),
        model: aiModel as VercelLanguageModel,
        system: args.system,
        // The app stores text-only chat messages, which are a compatible subset of the Vercel AI SDK's ModelMessage shape.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        messages: messages as any,
        abortSignal: args.abortSignal ? AbortSignal.any([signal, args.abortSignal]) : signal,
        onError: ({ error }) => {
          streamError = error;
        },
      });
      return { result, error: () => streamError };
    };

    // Output room doubles when an answer runs long: the first call uses the usual budget (the model's full cap on the shared key, the
    // provider's default on your own key); if it stops for length, the next call carries on where it stopped with twice the room,
    // up to the model's cap. A big generated page is never cut off, and a short answer never reserves more than it needs.
    async function* textStream() {
      let budget: number | undefined = access.shared ? cap : undefined;
      let messages: unknown = args.messages;
      let written = '';
      for (let round = 0; round < 4; round++) {
        const { result, error } = once(messages, budget);
        let piece = '';
        try {
          for await (const delta of result.textStream) {
            piece += delta;
            yield delta;
          }
        } catch (e) {
          if (round === 0) throw e;
          break; // a continuation that fails: keep the answer as it is
        }
        const failed = error();
        if (failed) {
          if (round === 0) throw failed instanceof Error ? failed : new Error(String(failed));
          break;
        }
        written += piece;
        const reason = await Promise.resolve(result.finishReason).catch(() => 'other');
        if (reason !== 'length' || !piece || signal.aborted) break;
        const next = Math.max(16_384, (budget ?? 8_192) * 2);
        budget = cap ? Math.min(next, cap) : next;
        messages = [
          ...(args.messages as unknown[]),
          { role: 'assistant', content: written },
          { role: 'user', content: 'You ran out of room. Continue exactly where you stopped, mid-word or mid-tag if needed. Do not repeat, restart or summarise anything already written.' },
        ];
      }
      if (!/\S/.test(written)) throw new Error('The model returned no answer text.');
    }

    return textStream();
  };

  const classifyWithModel: GenerateText = async (args) => {
    const result = await generateText({
      maxRetries: 0,
      ...modelCallSettings(access.provider, access.modelId, args.temperature),
      model: aiModel as VercelLanguageModel,
      system: args.system,
      prompt: args.prompt,
      ...(access.shared ? { maxOutputTokens: maxOutputFor(access.modelId) } : {}),
      abortSignal: args.abortSignal ? AbortSignal.any([signal, args.abortSignal]) : signal,
    });
    return result.text;
  };

  // A new mechanical assembly can benefit from a draft. Simple parts and follow-up edits go straight to composition.
  const complexCad = /\b(build|design|model|create|construct)\b/i.test(question)
    && /\b(centrifugal pump|turbine|gearbox|crankshaft|manifold|mechanical assembly)\b/i.test(question);
  // Intent: a decision-style judge (DeepSeek V4.1 Flash on OpenCode Go, four narrow questions in parallel) decides the medium, the relation
  // to what is on screen and which kind of 2D/3D answer; the rules decide when it is unsure or unreachable.
  const intentModel = access.provider === 'opencode-go' ? languageModel('opencode-go', access.apiKey, 'deepseek-v4.1-flash', access.sessionId, { meter, fallback: access.shared }) : aiModel;
  // The design step plans the layout on the same fast model as the intent check, in parallel with it and with research.
  const designText: GenerateText = async (args) => (await generateText({ maxRetries: 0, model: intentModel as VercelLanguageModel, system: args.system, prompt: args.prompt, maxOutputTokens: 180, ...modelCallSettings(access.provider, access.provider === 'opencode-go' ? 'deepseek-v4.1-flash' : access.modelId, args.temperature), abortSignal: args.abortSignal ? AbortSignal.any([signal, args.abortSignal]) : signal })).text;
  // The research brief only condenses snippets: the same fast model, so it never waits on a slow (or thinking) answer model.
  const briefText: GenerateText = async (args) => (await generateText({ maxRetries: 0, model: intentModel as VercelLanguageModel, system: args.system, prompt: args.prompt, maxOutputTokens: 700, ...modelCallSettings(access.provider, access.provider === 'opencode-go' ? 'deepseek-v4.1-flash' : access.modelId, args.temperature), abortSignal: args.abortSignal ? AbortSignal.any([signal, args.abortSignal]) : signal })).text;
  const savedComponents = readSavedComponents(body.templates);
  const askIntent = async (system: string, prompt: string, sig: AbortSignal) => (await generateText({ maxRetries: 0, model: intentModel as VercelLanguageModel, system, prompt, maxOutputTokens: 120, ...modelCallSettings(access.provider, access.provider === 'opencode-go' ? 'deepseek-v4.1-flash' : access.modelId, 0), abortSignal: AbortSignal.any([signal, sig]) })).text;
  let response = createArtifactStreamResponse(run.configure({
    planner: decisionPlanner({ ask: askIntent, timeoutMs: 4500 }),
    // Measured on Go: ~1.6 s to first token, ~65 tokens/s, so an 80-word brief lands in about 4 s, inside the research window.
    designer: { generateText: designText, timeoutMs: 5500 },
    // The writing layer (adapted from Human OS, MIT): answer first, plain words, no filler, honest about what is known.
    system: HUMAN_VOICE,
    ...(savedComponents ? { templates: savedComponents } : {}),
    // A new 3D model is built by its own agent while the prose and 2D visuals stream; it lands where the writer marked it.
    parallelScene: true,
    // The modeler sees a reference photo of the subject (Wikipedia's lead image) when the chosen model can read images.
    referenceImages: canSeeImages(access.modelId, { provider: access.provider }),
    abortSignal: signal,
    messages: withAttachments(local ? messages : await compactHistory(messages, classifyWithModel), files, Boolean(graphqlData)),
    query: question,
    scenes,
    ...(visualSources ? { visualSources } : {}),
    ...(data ? { data } : {}),
    generateTextStream,
    // The shared catalogue is bounded. BYOK and uncatalogued models use a request-local adapter.
    circuitBreaker: access.shared && tierOf(access.modelId)
      ? new CircuitBreaker({ key: `netra:shared:${access.modelId}` })
      : undefined,
    generateText: classifyWithModel,
    // A game is always a standalone artifact; otherwise honor the requested
    // mode (markdown / generative_ui / artifact) or auto-classify.
    // Default: Markdown with animated generative UI woven in (flow). A game or an explicit pick stays standalone.
    mode: game ? 'artifact' : mode ?? 'flow',
    visuals: 'always',
    followUps: true,
    // The chat's Markdown renders :good[...] :warn[...] :bad[...] value marks (app/components/Markdown.tsx).
    toneMarks: true,
    // Questions about how real things work are researched first: Wikimedia Enterprise when its token is configured (abstract, infobox
    // facts, how-it-works sections), else the free Wikipedia search. Failures are skipped, never fatal.
    search: local ? undefined : await researchSearch(),
    research: { generateText: briefText },
    ...(complexCad ? { agents: [modelerAgent({
      generateText: classifyWithModel,
      requireResearcher: false,
      when: ({ plan }) => !plan.trace.includes('scene-edit'),
    })] } : {}),
    game: game ?? false,
    // Theme/style hints are used only when auto resolves to generative UI.
    // Standalone artifacts stay self-contained and render with their own background.
    // Inline (seamless) UI matches the site; a picked preset overrides this and also styles standalone artifacts.
    // (Explicit fields would override the preset, so they are only sent when no preset was picked.)
    ...(stylePreset
      ? { stylePreset }
      : { theme: SITE_THEME, styleProfile: { aesthetic: 'dark' as const, mood: 'premium' as const, density: 'comfortable' as const, radius: '2xl' as const, colorScheme: 'dark' as const, visualComplexity: 'rich' as const } }),
    allowExternalFonts: true,
    allowVideoEmbeds: allowVideoEmbeds ?? true,
    allowModuleImports: allowModuleImports ?? game ?? false,
    allowForms: allowForms ?? true,
    allowScripts: true,
    temperature: 0.7,
  }));
  if (access.rate) for (const [name, value] of Object.entries(rateLimitHeaders(access.rate))) response.headers.set(name, value);
  response.headers.set('Cache-Control', 'no-store');
  if (!local && response.body) response = withUsage(response, meter, access.modelId);
  // Every answer is a run: its events are persisted, then sent as the run protocol (narration, task graph, tool calls, the answer itself).
  // Two ways out: the browser gets the stream (SSE), and the server keeps its own copy and appends the turn to the cloud chat when the
  // stream ends, so a refresh or a dropped connection never loses the answer (web chat only; MCP saves its own turns).
  if (!response.body || (!access.rate && !recorder)) return run.stream(response);
  // Keep the Worker alive until the answer is saved, even after the visitor leaves (Workers allow about 30 seconds past a disconnect).
  let settle: () => void = () => undefined;
  if (recorder) backgroundTask(new Promise<void>((resolve) => { settle = resolve; }));
  // Billing follows the outcome of the whole turn. An optional stage can fail while the answer succeeds.
  const frames = new SseDecoder();
  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  let completed = false;
  let failed = false;
  const watched = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        const events = frames.push(decoder.decode(value, { stream: !done }));
        if (done) events.push(...frames.flush());
        recorder?.push(events);
        const checkpoint = recorder?.checkpoint();
        if (checkpoint) backgroundTask(checkpoint);
        if (events.some((e) => e.type === 'done')) completed = true;
        if (events.some((e) => e.type === 'error')) failed = true;
        if (access.rate && (events.some((e) => e.type === 'error') || (done && !completed))) await access.release();
        if (done) {
          if (recorder) backgroundTask(recorder.finish(completed && !failed ? 'done' : failed ? 'error' : 'interrupted').finally(settle));
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (error) {
        if (access.rate) await access.release();
        if (recorder) backgroundTask(recorder.finish('interrupted').finally(settle));
        controller.error(error);
      }
    },
    cancel(reason) {
      // The visitor left: keep what was written so far.
      if (recorder) backgroundTask(recorder.finish(completed ? 'done' : 'interrupted').finally(settle));
      return reader.cancel(reason);
    },
  });
  return run.stream(new Response(watched, { status: response.status, statusText: response.statusText, headers: response.headers }));
}

/** The latest user message with its attachments folded in: document text appended, images as image parts (multimodal content). */
function withAttachments(messages: CoreMessage[], files: ReturnType<typeof prepareAttachments>, liveData: boolean): CoreMessage[] {
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'user' || typeof last.content !== 'string') return messages;
  const notes = [
    files.text,
    liveData ? "(Live data was fetched from the store's GraphQL API just now: answer from it, lead with the headline numbers, and build an interactive dashboard bound to it.)" : '',
  ].filter(Boolean).join('\n\n');
  if (!notes && !files.images.length) return messages;
  const text = notes ? `${last.content}\n\n${notes}` : last.content;
  const content = files.images.length
    ? [{ type: 'text', text }, ...files.images.map((i) => ({ type: 'image', image: i.base64, mediaType: i.mediaType }))]
    : text;
  return [...messages.slice(0, -1), { ...last, content } as CoreMessage];
}

/** The server-side copy of this answer, when it can be saved: a web chat with a valid chat id and an owner (account or device). */
async function answerRecorder(req: Request, body: { messages?: unknown }) {
  if (req.headers.get('X-Netra-Client') === 'mcp') return null;
  const chatId = req.headers.get('X-Session-Id') ?? '';
  const { db, bucket } = await cloudBindings();
  if (!db) return null;
  const owner = await ownerFor(req).catch(() => null);
  if (!owner) return null;
  const list = Array.isArray(body.messages) ? body.messages as Array<{ role?: unknown; content?: unknown }> : [];
  const last = [...list].reverse().find((m) => m.role === 'user');
  const prompt = typeof last?.content === 'string' ? last.content : Array.isArray(last?.content) ? (last.content as Array<{ type?: unknown; text?: unknown }>).filter((p) => p.type === 'text').map((p) => String(p.text ?? '')).join('\n') : '';
  return createAnswerRecorder({ db, bucket, owner, chatId, prompt: prompt.slice(0, 20_000) });
}

/**
 * Adds what the turn cost to the answer stream, as a "usage" event just before "done": the sum of every model call (the gateway prices
 * each call for the exact model). Waits a moment for the last call's usage chunk, which arrives with the end of its stream.
 */
function withUsage(response: Response, meter: UsageMeter, model: string): Response {
  const DONE = /event: artifact\ndata: \{"type":"done"/;
  const enc = new TextEncoder(), dec = new TextDecoder();
  let sent = false;
  const usageFrame = () => `event: artifact\ndata: ${JSON.stringify({ type: 'usage', usd: Math.round(meter.usd * 1e6) / 1e6, allowance: Math.round(meter.allowance * 1e6) / 1e6, inputTokens: meter.inputTokens, cachedTokens: meter.cachedTokens, contextTokens: meter.contextTokens, outputTokens: meter.outputTokens, calls: meter.calls, model: meter.fallback?.model ?? model, ...(meter.fallback ? { fallback: meter.fallback } : {}) })}\n\n`;
  const body = response.body!.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    async transform(chunk, controller) {
      const text = dec.decode(chunk, { stream: true });
      const m = sent ? null : DONE.exec(text);
      if (!m) { controller.enqueue(enc.encode(text)); return; }
      await new Promise((r) => setTimeout(r, 120));
      sent = true;
      controller.enqueue(enc.encode(text.slice(0, m.index) + usageFrame() + text.slice(m.index)));
    },
    flush(controller) { if (!sent) { sent = true; controller.enqueue(enc.encode(usageFrame())); } },
  }));
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

/**
 * Long sessions stay inside the model's window (DeepSeek V4.1 Flash: about 1M tokens). Past about 700K tokens of history, everything
 * but the latest 8 messages becomes one dense brief written by the same model (facts, decisions, what was built, open questions), and
 * every "[3D scene id=...]" reference is kept verbatim so earlier models can still be edited. If the brief fails, a plain trim keeps
 * the references and the most recent text.
 */
const COMPACT_AT_CHARS = 700_000 * 4;
async function compactHistory(messages: CoreMessage[], generate: GenerateText): Promise<CoreMessage[]> {
  const size = messages.reduce((n, m) => n + String(m.content).length, 0);
  if (size < COMPACT_AT_CHARS || messages.length <= 9) return messages;
  const keep = messages.slice(-8), old = messages.slice(0, -8);
  const refs = [...new Set(old.flatMap((m) => String(m.content).match(/\[3D scene id=[^\]]+\]/g) ?? []))];
  const transcript = old.map((m) => `${m.role.toUpperCase()}: ${String(m.content)}`).join('\n\n').slice(-COMPACT_AT_CHARS);
  let brief = '';
  try {
    brief = (await generate({
      system: 'You compact a long tutoring conversation so it can continue. Write a dense brief (at most 1500 words): what the student is learning, every fact and number established, decisions and preferences, every visual and 3D model built (title, what it shows, its scene id), and open questions. No preamble.',
      prompt: transcript,
      temperature: 0.2,
    })).trim();
  } catch { /* fall back to a plain trim */ }
  const head = brief || old.slice(-6).map((m) => `${m.role}: ${String(m.content).slice(0, 4000)}`).join('\n');
  const note: CoreMessage = { role: 'user', content: `[Earlier conversation, compacted to stay within the model's memory]\n${head}${refs.length ? `\n\nScenes built earlier (still editable): ${refs.join(' ')}` : ''}` };
  const ack: CoreMessage = { role: 'assistant', content: 'Understood: I have the earlier conversation in mind.' };
  return [note, ack, ...keep];
}

/** Saved components from the visitor's device: at most 10, kebab-case ids that are not built-ins, 36K each, 90K in total. */
function readSavedComponents(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const builtins = new Set<string>(BUILTIN_TEMPLATE_IDS);
  const out: Record<string, string> = {};
  let total = 0;
  for (const [id, source] of Object.entries(raw as Record<string, unknown>).slice(0, 10)) {
    if (!/^[a-z][a-z0-9-]{1,47}$/.test(id) || builtins.has(id) || typeof source !== 'string' || !source.trim() || source.length > 36_000) continue;
    if (total + source.length > 90_000) break;
    out[id] = source;
    total += source.length;
  }
  return Object.keys(out).length ? out : undefined;
}
