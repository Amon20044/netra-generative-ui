import type { ArtifactStreamEvent } from 'netra-engine';
import type { ChatMessage, HtmlArtifact, MessagePart } from 'netra-engine/client';
import { canvasBody, canvasKind, sha256Hex } from './canvas-codec';
import { randomToken, type D1Like, type R2Like } from './cloud-db';
import { CHAT_ID_RE, CloudError, loadChat, saveChat } from './cloud-store';

/**
 * The server's copy of an answer. The chat route streams every event to the browser (SSE) and also folds it
 * here; when the stream ends (finished, failed or the visitor left) the turn is appended to the chat in the
 * cloud store. A refresh, a closed tab or a dropped connection therefore never loses a finished answer, and
 * the chat opens the same on another device. The browser's own sync later replaces it with its richer copy.
 */
export interface AnswerRecorder {
  push(events: ArtifactStreamEvent[]): void;
  /**
   * Save the answer so far (its text and every finished canvas), at most every few seconds, while it is still being written. The copy
   * reads as "stopped before it finished" until the final save replaces it, so if the server is stopped mid-answer (a closed tab gives
   * it about 30 more seconds on Workers) the chat still opens with everything written up to the last checkpoint.
   * Returns the save in flight (keep it alive with `waitUntil`), or undefined when nothing is due.
   */
  checkpoint(): Promise<void> | undefined;
  /** Persist once. `interrupted` marks an answer that did not finish. */
  finish(outcome: 'done' | 'error' | 'interrupted'): Promise<void>;
}

/** How often a long answer is checkpointed while it streams. */
const CHECKPOINT_MS = 6_000;

export function foldAnswerEvent(assistant: ChatMessage, artifacts: Record<string, HtmlArtifact>, touched: Set<string>, event: ArtifactStreamEvent) {
  const parts = (assistant.parts ??= []) as MessagePart[];
  const t = Date.now();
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
      if (!parts.some((p) => p.type === 'ui' && p.artifactId === event.artifactId)) parts.push({ type: 'ui', artifactId: event.artifactId, title: event.title });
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
    case 'error': if (!event.recoverable) assistant.error = { message: event.message }; break;
    default: break;
  }
}

/** Append (or replace) the turn that starts at the last user message equal to `prompt`. */
export async function appendTurn(db: D1Like, bucket: R2Like | null, owner: string, chatId: string, turn: { prompt: string; assistant: ChatMessage; artifacts: Record<string, HtmlArtifact>; touched: Set<string> }) {
  const prior = await loadChat(db, bucket, owner, chatId).catch((e) => { if (e instanceof CloudError && e.status === 404) return null; throw e; });
  const history = (prior?.messages ?? []) as ChatMessage[];
  // The browser may already have synced this question (and part of the answer): replace what follows it instead of duplicating it.
  let lastUser = -1;
  for (let i = history.length - 1; i >= 0; i--) if (history[i]!.role === 'user') { lastUser = i; break; }
  const sameTurn = lastUser >= 0 && history[lastUser]!.content.trim() === turn.prompt.trim();
  const base = sameTurn ? history.slice(0, lastUser + 1) : [...history, { id: `m_${randomToken(12)}`, role: 'user', content: turn.prompt } as ChatMessage];
  const messages = [...base, turn.assistant];
  // Only this answer's canvases are sent (with bodies); earlier ones keep their stored pointers (complete: false keeps them).
  const canvases = await Promise.all(Object.values(turn.artifacts).filter((a) => turn.touched.has(a.id) && (a.html || a.source)).map(async (a) => {
    const body = canvasBody(a);
    return { id: a.id, sha256: await sha256Hex(body), kind: canvasKind(a), title: a.title, body };
  }));
  await saveChat(db, bucket, owner, chatId, { title: (prior?.chat?.title || messages.find((m) => m.role === 'user')?.content || turn.prompt).slice(0, 80), messages, canvases, complete: false });
}

export function createAnswerRecorder(ctx: { db: D1Like; bucket: R2Like | null; owner: string; chatId: string; prompt: string }): AnswerRecorder | null {
  if (!CHAT_ID_RE.test(ctx.chatId) || !ctx.prompt.trim()) return null;
  const assistant: ChatMessage = { id: `m_${randomToken(12)}`, role: 'assistant', content: '', parts: [] };
  const artifacts: Record<string, HtmlArtifact> = {};
  const touched = new Set<string>();
  let saved: Promise<void> | undefined;
  // Saves run one after another, so an older checkpoint can never land after the final answer.
  let queue: Promise<void> = Promise.resolve();
  let lastAt = Date.now();
  let lastMark = '';
  const mark = () => `${assistant.content.length}:${Object.values(artifacts).filter((a) => a.status === 'complete').map((a) => `${a.id}@${a.revision ?? 0}`).join(',')}`;
  return {
    push(events) { for (const e of events) foldAnswerEvent(assistant, artifacts, touched, e); },
    checkpoint() {
      if (saved || Date.now() - lastAt < CHECKPOINT_MS) return undefined;
      const now = mark();
      if (now === lastMark || (!assistant.content.trim() && !touched.size)) return undefined;
      lastAt = Date.now();
      lastMark = now;
      // A snapshot: finished canvases only (a half-written scene is not worth a stored copy), and the parts that point at them.
      const done = Object.fromEntries(Object.entries(artifacts).filter(([, a]) => a.status === 'complete').map(([id, a]) => [id, { ...a }]));
      const copy: ChatMessage = {
        ...assistant,
        parts: (assistant.parts ?? []).filter((p) => p.type !== 'ui' || Boolean(done[p.artifactId])).map((p) => ({ ...p })),
        error: assistant.error ?? { message: 'The connection dropped before the answer finished.', code: 'stream_interrupted' },
      };
      const touchedNow = new Set([...touched].filter((id) => done[id]));
      queue = queue.then(() => appendTurn(ctx.db, ctx.bucket, ctx.owner, ctx.chatId, { prompt: ctx.prompt, assistant: copy, artifacts: done, touched: touchedNow })).catch(() => undefined);
      return queue;
    },
    finish(outcome) {
      saved ??= queue.then(async () => {
        if (!assistant.content.trim() && !touched.size) return; // nothing worth keeping
        for (const a of Object.values(artifacts)) if (a.status === 'streaming') a.status = 'complete';
        // An answer that ended early keeps what arrived and says why (shown with a retry), instead of looking finished.
        if (outcome !== 'done' && !assistant.error) {
          assistant.error = outcome === 'error'
            ? { message: 'This answer stopped because of an error.' }
            : { message: 'The connection dropped before the answer finished.', code: 'stream_interrupted' };
        }
        await appendTurn(ctx.db, ctx.bucket, ctx.owner, ctx.chatId, { prompt: ctx.prompt, assistant, artifacts, touched });
      }).catch(() => undefined);
      return saved;
    },
  };
}
