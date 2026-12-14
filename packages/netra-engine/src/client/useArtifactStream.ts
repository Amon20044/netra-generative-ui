"use client";

import * as React from "react";
import { readArtifactStream } from "../stream/sse.js";
import { ComponentLibrary } from "./componentLibrary.js";
import { emptyRunState, reduceRunEvent, type RunState } from "../agent/state.js";
import { RUN_ID_HEADER, type RunEvent } from "../agent/events.js";
import type { RunCommand } from "../agent/run.js";
import { createArtifactId, createMessageId } from "../core/createIds.js";
import { renderTemplate } from "../templates/engine.js";
import { prepareTemplateData } from "../templates/builtins.js";
import { getClientTemplates } from "../plugins/plugin.js";
import type { ResponsePlan } from "../planner/plan.js";
import { ArtifactRequestError } from "../errors/ArtifactRequestError.js";
import { rebaseEdit } from "./rebaseEdit.js";
import type { HtmlArtifact } from "../types/artifact.js";
import type {
  ArtifactStreamStatus,
  ChatMessage,
  MessagePart,
  StageInfo,
  UseArtifactStreamOptions,
  UseArtifactStreamReturn,
  VisualReviewState,
} from "../types/client.js";
import type { ArtifactMode } from "../types/stream.js";
import { probeHtml, runReviewLoop } from "./visualReview.js";
import { asksForCode, inspectHtml } from "./inspectHtml.js";
import { runPolishLoop } from "./polishLoop.js";

function appendText(parts: MessagePart[] | undefined, delta: string): MessagePart[] | undefined {
  if (!parts) return undefined;
  const last = parts[parts.length - 1];
  if (last?.type === "text") return [...parts.slice(0, -1), { type: "text", text: last.text + delta }];
  return [...parts, { type: "text", text: delta }];
}

/** The wire form of the whole history. Only the two most recent scenes carry their JSON (older ones become a plain marker). */
function wireHistory(history: ChatMessage[], artifacts: Record<string, HtmlArtifact>): { messages: Array<{ role: ChatMessage["role"]; content: string }>; scenes: Record<string, unknown>; visualSources: Record<string, { title?: string; html: string }> } {
  // Six of each stay editable in place (canvases can travel by pointer, so the payload no longer limits this).
  const budget = { left: 6, ids: [] as string[], visuals: 6, visualIds: [] as string[] };
  const messages = [...history].reverse().map((m) => toWire(m, artifacts, budget)).reverse();
  const scenes: Record<string, unknown> = {};
  for (const id of budget.ids) { const d = artifacts[id]?.source?.data; if (d) scenes[id] = d; }
  const visualSources: Record<string, { title?: string; html: string }> = {};
  for (const id of budget.visualIds.reverse()) { const a = artifacts[id]; if (a?.html) visualSources[id] = { ...(a.title ? { title: a.title } : {}), html: a.html }; }
  return { messages, scenes, visualSources };
}

/** Largest generative UI that stays editable in place (characters of HTML). */
const MAX_EDITABLE_VISUAL = 180_000;

/** What the model should see for an earlier turn: text, with a marker where each visual was. */
function toWire(message: ChatMessage, artifacts: Record<string, HtmlArtifact> = {}, budget: { left: number; ids: string[]; visuals?: number; visualIds?: string[] } = { left: 3, ids: [] }): { role: ChatMessage["role"]; content: string } {
  const { role, content, parts } = message;
  if (!parts || !parts.some((p) => p.type === "ui")) return { role, content };
  const text = parts
    .map((p) => {
      if (p.type === "text") return p.text;
      const a = artifacts[p.artifactId];
      const title = (p.title ?? a?.title ?? "visual").replace(/"/g, "'").slice(0, 60);
      // A 3D scene is referenced by id only; its data travels beside the messages (`scenes`), so the model reads a compact outline, not the JSON.
      if (a?.source?.template === "scene3d" && budget.left > 0 && a.source.data && typeof a.source.data === "object" && !(a.source.data as { live?: unknown }).live) {
        budget.left--;
        budget.ids.push(p.artifactId);
        return `\n\n[3D scene id=${p.artifactId} title="${title}"]\n\n`;
      }
      // Generative UI travels the same way (its source beside the messages, `visualSources`), so it can be edited in place: create, update, delete.
      if (a && a.source?.template !== "scene3d" && a.html && a.html.length <= MAX_EDITABLE_VISUAL && budget.visualIds && (budget.visuals ?? 0) > 0) {
        budget.visuals = (budget.visuals ?? 0) - 1;
        budget.visualIds.push(p.artifactId);
        return `\n\n[visual id=${p.artifactId} title="${title}"]\n\n`;
      }
      return `\n\n[visual shown here: ${title}]\n\n`;
    })
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { role, content: text };
}

/**
 * Drives a chat against a `netra-engine` SSE endpoint. Reduces the event
 * protocol into `messages` + `artifacts`, exposing `sendMessage`, `stop`, and
 * `reset`. Markdown answers update a message; HTML answers also build an
 * artifact record consumed by `HtmlArtifactCard`.
 */
export function useArtifactStream(
  options: UseArtifactStreamOptions,
): UseArtifactStreamReturn {
  const { endpoint, body, headers, initialMessages, initialArtifacts, onError, visualReview, runEndpoint, componentLibrary, canvasRef, quietAfterMs = 20_000, idleTimeoutMs, stallTimeoutMs } = options;
  // "Still working": turns on after a quiet spell while streaming, off at the next event.
  const [quiet, setQuiet] = React.useState(false);
  const quietTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const heard = React.useCallback((active: boolean) => {
    if (quietTimer.current) clearTimeout(quietTimer.current);
    quietTimer.current = undefined;
    setQuiet((q) => (q ? false : q));
    if (active && quietAfterMs > 0) quietTimer.current = setTimeout(() => setQuiet(true), quietAfterMs);
  }, [quietAfterMs]);
  React.useEffect(() => () => { if (quietTimer.current) clearTimeout(quietTimer.current); }, []);
  // The device's component library (created once, in the browser only).
  const libraryRef = React.useRef<ComponentLibrary | null>(null);
  if (componentLibrary && !libraryRef.current && typeof window !== "undefined") libraryRef.current = componentLibrary === true ? new ComponentLibrary() : componentLibrary;

  const [messages, setMessages] = React.useState<ChatMessage[]>(
    initialMessages ?? [],
  );
  const [artifacts, setArtifacts] = React.useState<Record<string, HtmlArtifact>>(() => {
    // A restored visual is complete by definition: anything that was mid-stream when the page closed is settled to what it had.
    const out: Record<string, HtmlArtifact> = {};
    for (const [id, a] of Object.entries(initialArtifacts ?? {})) out[id] = a.status === "streaming" ? { ...a, status: a.html || a.snapshot ? "complete" : "error" } : a;
    return out;
  });
  const [status, setStatus] = React.useState<ArtifactStreamStatus>("idle");
  const [mode, setMode] = React.useState<ArtifactMode | null>(null);
  const [error, setError] = React.useState<Error | null>(null);
  const [plan, setPlan] = React.useState<ResponsePlan | null>(null);
  const [stages, setStages] = React.useState<StageInfo[]>([]);
  const [run, setRun] = React.useState<RunState | null>(null);
  const runIdRef = React.useRef<string | null>(null);
  const [review, setReview] = React.useState<UseArtifactStreamReturn["review"]>(null);
  const [reviews, setReviews] = React.useState<Record<string, VisualReviewState>>({});
  // Visuals from a restored chat were reviewed (or kept) before: they are never edited behind the reader's back.
  const reviewedRef = React.useRef<Set<string>>(new Set(Object.keys(initialArtifacts ?? {})));
  const mountedRef = React.useRef(true);
  React.useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  const reviewRef = React.useRef(visualReview);
  reviewRef.current = visualReview;
  const [templates, setTemplates] = React.useState<Record<string, string>>(() => getClientTemplates());
  const templatesRef = React.useRef(templates);
  const artifactsRef = React.useRef(artifacts);

  const abortRef = React.useRef<AbortController | null>(null);
  const messagesRef = React.useRef<ChatMessage[]>(messages);
  // The last request, so `retry` can rewind to a consistent state and resend.
  const lastRequestRef = React.useRef<{
    text: string;
    overrides?: Record<string, unknown>;
  } | null>(null);

  React.useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  React.useEffect(() => {
    templatesRef.current = templates;
  }, [templates]);
  React.useEffect(() => {
    artifactsRef.current = artifacts;
  }, [artifacts]);

  // Reconcile: whatever was still streaming when the connection ended (done, error,
  // abort) is settled to its last known content so no card hangs in "building".
  const settleArtifacts = React.useCallback(() => {
    setArtifacts((prev) => {
      let changed = false;
      const next: Record<string, HtmlArtifact> = {};
      for (const [id, a] of Object.entries(prev)) {
        if (a.status === "streaming") {
          changed = true;
          next[id] = {
            ...a,
            status: a.html.trim() || a.snapshot.trim() ? "complete" : "error",
            snapshot: a.snapshot || a.html,
          };
        } else next[id] = a;
      }
      return changed ? next : prev;
    });
  }, []);

  const patchArtifact = React.useCallback(
    (id: string, patch: Partial<HtmlArtifact>) => {
      setArtifacts((prev) => {
        const now = Date.now();
        const existing =
          prev[id] ??
          ({
            id,
            title: "Untitled artifact",
            type: "html",
            html: "",
            snapshot: "",
            camouflage: false,
            status: "streaming",
            createdAt: now,
            updatedAt: now,
          } satisfies HtmlArtifact);
        return { ...prev, [id]: { ...existing, ...patch, updatedAt: now } };
      });
    },
    [],
  );

  const ensureAssistantMessage = React.useCallback(
    (id: string | null, mode: ArtifactMode | null): string => {
      if (id) return id;
      const nextId = createMessageId();
      setMessages((prev) => [
        ...prev,
        {
          id: nextId,
          role: "assistant",
          content: "",
          mode: mode ?? undefined,
        },
      ]);
      return nextId;
    },
    [],
  );

  const patchMessage = React.useCallback(
    (id: string, patch: Partial<ChatMessage>) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, ...patch } : m)),
      );
    },
    [],
  );

  const runCommand = React.useCallback(async (command: RunCommand): Promise<boolean> => {
    const id = runIdRef.current;
    if (!runEndpoint || !id) return false;
    try {
      const res = await fetch(runEndpoint, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify({ id, command }) });
      return res.ok;
    } catch {
      return false;
    }
  }, [runEndpoint, headers]);

  const stop = React.useCallback(() => {
    // Cancelling on the server stops the model and tool calls too, not only the browser's read.
    if (runIdRef.current && runEndpoint) void runCommand({ type: "cancel", reason: "Stopped by the user" });
    abortRef.current?.abort();
    abortRef.current = null;
    settleArtifacts();
  }, [settleArtifacts, runEndpoint, runCommand]);

  const reset = React.useCallback(() => {
    stop();
    setMessages([]);
    setArtifacts({});
    setStatus("idle");
    setMode(null);
    setError(null);
    setPlan(null);
    setStages([]);
    setRun(null);
    runIdRef.current = null;
    setReview(null);
    setReviews({});
    reviewedRef.current = new Set();
    setTemplates(getClientTemplates());
  }, [stop]);

  const sendMessage = React.useCallback(
    async (text: string, bodyOverrides?: Record<string, unknown>) => {
      const trimmed = text.trim();
      if (!trimmed || status === "streaming" || status === "submitted") return;

      setError(null);
      setMode(null);
      setPlan(null);
      setStages([]);
      setRun(null);
      runIdRef.current = null;
      setReview(null);
      lastRequestRef.current = { text: trimmed, overrides: bodyOverrides };

      const userMessage: ChatMessage = {
        id: createMessageId(),
        role: "user",
        content: trimmed,
      };
      const history = [...messagesRef.current, userMessage];
      setMessages(history);
      setStatus("submitted");

      const controller = new AbortController();
      abortRef.current = controller;

      let assistantId: string | null = null;
      const startedAt = performance.now();
      let timedOut = false;
      let currentMode: ArtifactMode | null = null;
      const trail: StageInfo[] = [];
      // What each editable visual looked like when this request left: an edit that comes back for an older copy is rebased, not applied.
      const sentBase = new Map<string, string>();

      try {
        const post = (inline: boolean) => fetch(endpoint, {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify((() => {
            const wire = wireHistory(history, artifactsRef.current);
            for (const id of [...Object.keys(wire.visualSources), ...Object.keys(wire.scenes)]) { const a = artifactsRef.current[id]; if (a) sentBase.set(id, a.html || a.snapshot || ""); }
            // Canvases the host has already stored travel as pointers; the server loads them (a stale pointer is answered 409 and resent inline).
            const canvasRefs: Record<string, string> = {};
            if (canvasRef && !inline) {
              for (const group of [wire.scenes, wire.visualSources] as Record<string, unknown>[]) for (const id of Object.keys(group)) {
                const a = artifactsRef.current[id];
                let ref: string | null | undefined;
                try { ref = a ? canvasRef(id, a) : undefined; } catch { ref = undefined; }
                if (typeof ref === "string" && ref) { canvasRefs[id] = ref; delete group[id]; }
              }
            }
            // Components designed in earlier answers or sessions that fit this question: the model reuses them instead of redesigning.
            const known = libraryRef.current && !(body?.templates || bodyOverrides?.templates) ? libraryRef.current.relevant(trimmed) : {};
            return { ...body, ...bodyOverrides, ...(Object.keys(known).length ? { templates: known } : {}), messages: wire.messages, ...(Object.keys(wire.scenes).length ? { scenes: wire.scenes } : {}), ...(Object.keys(wire.visualSources).length ? { visualSources: wire.visualSources } : {}), ...(Object.keys(canvasRefs).length ? { canvasRefs } : {}) };
          })()),
        });
        // The server must at least answer within 90 s; a request that never gets a response would otherwise wait forever.
        const noResponse = setTimeout(() => { timedOut = true; controller.abort(); }, 90_000);
        let response: Response;
        try {
          response = await post(false);
          if (response.status === 409 && canvasRef) {
            const detail = await response.clone().json().catch(() => null) as { code?: unknown } | null;
            if (detail?.code === "canvas_missing") response = await post(true);
          }
        } finally {
          clearTimeout(noResponse);
        }

        if (!response.ok || !response.body) {
          throw response.ok
            ? new Error("The server returned an empty response.")
            : await ArtifactRequestError.fromResponse(response);
        }

        setStatus("streaming");

        // The run protocol: every event also folds into the live workspace, flushed to React at most every ~100ms.
        const runId = response.headers.get(RUN_ID_HEADER);
        runIdRef.current = runId;
        let runState: RunState = emptyRunState();
        let flushTimer: ReturnType<typeof setTimeout> | undefined;
        const flushRun = () => {
          flushTimer = undefined;
          const snapshot = runState;
          setRun(snapshot);
          if (assistantId) { const owner = assistantId; setMessages((prev) => prev.map((m) => (m.id === owner ? { ...m, run: snapshot } : m))); }
        };
        heard(true);
        const onRunEvent = (e: RunEvent) => {
          heard(true);
          runState = reduceRunEvent(runState, e);
          if (e.type === "run.completed" || e.type === "run.failed" || e.type === "run.cancelled") { if (flushTimer) clearTimeout(flushTimer); flushRun(); }
          else if (!flushTimer) flushTimer = setTimeout(flushRun, 100);
        };
        const resume = runId && runEndpoint
          ? (after: number) => fetch(`${runEndpoint}${runEndpoint.includes("?") ? "&" : "?"}id=${encodeURIComponent(runId)}&after=${after}`, { headers, signal: controller.signal }).then((r) => (r.ok ? r : undefined))
          : undefined;

        for await (const ev of readArtifactStream(response, controller.signal, { onRunEvent, resume, ...(idleTimeoutMs !== undefined ? { idleTimeoutMs } : {}), ...(stallTimeoutMs !== undefined ? { stallTimeoutMs } : {}) })) {
          heard(true);
          switch (ev.type) {
            case "mode": {
              currentMode = ev.mode;
              setMode(ev.mode);
              break;
            }
            case "plan": {
              setPlan(ev.plan);
              break;
            }
            case "stage": {
              const seen = trail.find((x) => x.id === ev.id);
              const next: StageInfo = { at: seen?.at ?? Date.now(), id: ev.id, label: ev.label, status: ev.status, detail: ev.detail, sources: ev.sources ?? trail.find((x) => x.id === ev.id)?.sources, role: ev.role ?? trail.find((x) => x.id === ev.id)?.role, from: ev.from ?? trail.find((x) => x.id === ev.id)?.from, ms: ev.ms, needs: ev.needs ?? trail.find((x) => x.id === ev.id)?.needs };
              const at = trail.findIndex((x) => x.id === ev.id);
              if (at === -1) trail.push(next); else trail[at] = next;
              setStages([...trail]);
              // the trail lives on the answer too, so it is saved with the conversation
              if (assistantId) { const owner = assistantId; setMessages((prev) => prev.map((m) => (m.id === owner ? { ...m, stages: [...trail] } : m))); }
              break;
            }
            case "template_define": {
              setTemplates((prev) => (prev[ev.id] === ev.source ? prev : { ...prev, [ev.id]: ev.source }));
              libraryRef.current?.add(ev.id, ev.source, { query: trimmed });
              break;
            }
            case "message_start": {
              assistantId = ev.messageId;
              {
                const owner = ev.messageId;
                // stages that arrived before the message (intent, research) belong to it
                if (trail.length) queueMicrotask(() => setMessages((prev) => prev.map((m) => (m.id === owner ? { ...m, stages: [...trail] } : m))));
                if (runState.lastSeq) queueMicrotask(() => flushRun());
              }
              setMessages((prev) => [
                ...prev,
                {
                  id: ev.messageId,
                  role: "assistant",
                  content: "",
                  mode: currentMode ?? undefined,
                  // `flow` answers keep text and visuals in stream order.
                  ...(currentMode === "flow" ? { parts: [] } : {}),
                },
              ]);
              break;
            }
            case "message_delta": {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === ev.messageId
                    ? { ...m, content: m.content + ev.delta, parts: appendText(m.parts, ev.delta) }
                    : m,
                ),
              );
              break;
            }
            case "message_done": {
              patchMessage(ev.messageId, { content: ev.content });
              break;
            }
            case "artifact_start": {
              if (ev.template) libraryRef.current?.touch(ev.template, ev.title);
              assistantId = ensureAssistantMessage(assistantId, currentMode);
              patchArtifact(ev.artifactId, {
                title: ev.title,
                camouflage: ev.camouflage === true,
                status: "streaming",
                ...(ev.template ? { source: { template: ev.template, data: ev.data } } : {}),
              });
              {
                const owner = assistantId;
                const part: MessagePart = { type: "ui", artifactId: ev.artifactId, title: ev.title };
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === owner
                      ? {
                          ...m,
                          artifactId: m.artifactId ?? ev.artifactId,
                          ...(m.parts ? { parts: [...m.parts, part] } : {}),
                        }
                      : m,
                  ),
                );
              }
              break;
            }
            case "artifact_delta": {
              setArtifacts((prev) => {
                const existing = prev[ev.artifactId];
                if (!existing) return prev;
                return {
                  ...prev,
                  [ev.artifactId]: {
                    ...existing,
                    html: existing.html + ev.delta,
                    updatedAt: Date.now(),
                  },
                };
              });
              break;
            }
            case "artifact_snapshot": {
              patchArtifact(ev.artifactId, { snapshot: ev.html });
              break;
            }
            case "artifact_done": {
              patchArtifact(ev.artifactId, {
                ...(ev.source ? {source:ev.source} : {}),
                html: ev.html,
                snapshot: ev.html,
                status: "complete",
              });
              break;
            }
            case "scene_build": {
              // A 3D scene is being built live: collect the steps; the card forwards them to the frame, which shows the model growing.
              setArtifacts((prev) => {
                const a = prev[ev.artifactId];
                if (!a) return prev;
                // An edit of a scene that changed after this request left: its steps were computed on the old copy; the replace rebases it.
                if (sentBase.has(ev.artifactId) && (a.html || a.snapshot || "") !== sentBase.get(ev.artifactId)) return prev;
                const live = a.live ?? { baseHtml: a.snapshot || a.html, ops: [] };
                const finalSet = ev.ops.find((o) => o.op === "set");
                return {
                  ...prev,
                  [ev.artifactId]: {
                    ...a,
                    live: { baseHtml: live.baseHtml, ops: [...live.ops, ...ev.ops] },
                    ...(finalSet && finalSet.op === "set" ? { source: { template: "scene3d", data: finalSet.spec } } : {}),
                    updatedAt: Date.now(),
                  },
                };
              });
              break;
            }
            case "artifact_replace": {
              // Correction: the reviewed visual replaces the earlier one in place (same id, same position).
              setArtifacts((prev) => {
                const existing = prev[ev.artifactId];
                if (!existing) return prev;
                const base = sentBase.get(ev.artifactId);
                if (base !== undefined && (existing.html || existing.snapshot || "") !== base) {
                  // Revision precondition failed: re-apply the edit to the newer copy, or keep the newer copy and report a conflict.
                  const rebased = rebaseEdit(existing, ev, templatesRef.current);
                  if (!rebased) return { ...prev, [ev.artifactId]: { ...existing, conflict: { reason: ev.reason, at: Date.now() }, updatedAt: Date.now() } };
                  return { ...prev, [ev.artifactId]: { ...existing, html: rebased.html, snapshot: rebased.html, status: "complete", revision: (existing.revision ?? 0) + 1, revisionReason: `${ev.reason} (re-applied to the newer version)`, ...(rebased.source ? { source: rebased.source } : {}), conflict: undefined, updatedAt: Date.now() } };
                }
                return {
                  ...prev,
                  [ev.artifactId]: {
                    ...existing,
                    conflict: undefined,
                    html: ev.html,
                    snapshot: ev.html,
                    status: "complete",
                    revision: ev.revision,
                    revisionReason: ev.reason,
                    ...(ev.template ? { source: { template: ev.template, data: ev.data } } : {}),
                    updatedAt: Date.now(),
                  },
                };
              });
              break;
            }
            case "artifact_remove": {
              // Deletion: drop the visual and its slot in the message.
              setArtifacts((prev) => {
                if (!(ev.artifactId in prev)) return prev;
                const { [ev.artifactId]: _gone, ...rest } = prev;
                return rest;
              });
              setMessages((prev) =>
                prev.map((m) =>
                  m.parts?.some((p) => p.type === "ui" && p.artifactId === ev.artifactId)
                    ? {
                        ...m,
                        parts: m.parts.filter((p) => !(p.type === "ui" && p.artifactId === ev.artifactId)),
                        artifactId: m.artifactId === ev.artifactId ? m.parts.flatMap((p) => (p.type === "ui" && p.artifactId !== ev.artifactId ? [p.artifactId] : []))[0] : m.artifactId,
                      }
                    : m,
                ),
              );
              break;
            }
            case "review": {
              setReview({ findings: ev.findings, fixed: ev.fixed, removed: ev.removed, by: ev.by });
              break;
            }
            case "error": {
              const err = new Error(ev.message);
              setError(err);
              onError?.(err);
              if (!ev.recoverable) setStatus("error");
              break;
            }
            case "usage": {
              if (assistantId) { const owner = assistantId, usage = { usd: ev.usd, allowance: ev.allowance, inputTokens: ev.inputTokens, cachedTokens: ev.cachedTokens, contextTokens: ev.contextTokens, outputTokens: ev.outputTokens, calls: ev.calls, model: ev.model, ms: Math.round(performance.now() - startedAt), ...(ev.fallback ? { fallback: ev.fallback } : {}) }; setMessages((prev) => prev.map((m) => (m.id === owner ? { ...m, usage } : m))); }
              break;
            }
            case "done": {
              break;
            }
          }
        }

        if (flushTimer) clearTimeout(flushTimer);
        if (runState.lastSeq) flushRun();
        heard(false);
        settleArtifacts();
        setStatus((s) => (s === "error" ? s : "done"));
      } catch (err) {
        heard(false);
        settleArtifacts();
        if (controller.signal.aborted && !timedOut) {
          setStatus("idle");
          return;
        }
        const e = timedOut ? Object.assign(new Error("The server did not respond, so we stopped waiting."), { code: "no_response" }) : err instanceof Error ? err : new Error(String(err));
        // Every failure ends in a clear state on the answer itself: open steps close as failed, the run is marked failed, and the
        // reason is kept on the message (saved with the chat) so the host can show it next to a retry.
        const code = (err as { code?: unknown })?.code;
        const failure = { message: e.message, ...(typeof code === "string" ? { code } : {}) };
        const at = new Date().toISOString();
        if (assistantId) {
          const owner = assistantId;
          setMessages((prev) => prev.map((m) => m.id !== owner ? m : {
            ...m,
            error: failure,
            ...(m.stages ? { stages: m.stages.map((st) => (st.status === "start" ? { ...st, status: "error" as const } : st)) } : {}),
            ...(m.run && m.run.status === "running" ? { run: { ...m.run, status: "failed" as const, endedAt: at } } : {}),
          }));
        }
        setRun((r) => (r && r.status === "running" ? { ...r, status: "failed", endedAt: at } : r));
        setStages((list) => list.map((st) => (st.status === "start" ? { ...st, status: "error" as const } : st)));
        // The server may still be working on a run the client gave up on: stop it so it does not keep spending.
        if (runIdRef.current && runEndpoint) void runCommand({ type: "cancel", reason: "The client stopped waiting" });
        setError(e);
        onError?.(e);
        setStatus("error");
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [
      endpoint,
      headers,
      body,
      status,
      patchArtifact,
      patchMessage,
      ensureAssistantMessage,
      settleArtifacts,
      onError,
      runEndpoint,
      canvasRef,
      heard,
      idleTimeoutMs,
      stallTimeoutMs,
      runCommand,
    ],
  );

  /** Record a step of the agent trail on the message that owns this visual (so it shows, and is saved, with the answer). */
  const pushStage = React.useCallback((artifactId: string, stage: StageInfo) => {
    setMessages((prev) => prev.map((m) => {
      if (!m.parts?.some((p) => p.type === "ui" && p.artifactId === artifactId)) return m;
      const list = [...(m.stages ?? [])];
      const at = list.findIndex((x) => x.id === stage.id);
      if (at === -1) list.push(stage); else list[at] = stage;
      return { ...m, stages: list };
    }));
  }, []);

  /**
   * The 2D enhancement loop for one visual: measure every state, look at pictures, improve, test the candidate, compare blind, and only then
   * show it. See `runPolishLoop`.
   */
  const runDesignReview = React.useCallback(
    async (artifactId: string, query: string, cancelled: () => boolean) => {
      const cfg = reviewRef.current;
      const start = artifactsRef.current[artifactId];
      if (!cfg || !start) return;
      const html = start.html || start.snapshot;
      const post = async <T,>(payload: Record<string, unknown>): Promise<T | null> => {
        const res = await fetch(cfg.endpoint, { method: "POST", headers: { "Content-Type": "application/json", ...(headers ?? {}), ...(cfg.headers ?? {}) }, body: JSON.stringify(payload) });
        return res.ok ? ((await res.json()) as T) : null;
      };
      // Measure at the width the reader actually sees it.
      const visible = typeof document === "undefined" ? undefined : document.querySelector(`[data-nx-artifact="${CSS.escape(artifactId)}"] iframe`)?.clientWidth;
      const code = asksForCode(query);
      const set = (patch: Partial<VisualReviewState> & { version: number; state: VisualReviewState["state"] }) =>
        setReviews((prev) => ({ ...prev, [artifactId]: { ...prev[artifactId], issues: prev[artifactId]?.issues ?? [], ...patch } }));
      let accepted = html;
      const moved = () => { const cur = artifactsRef.current[artifactId]; return !cur || (cur.html || cur.snapshot) !== accepted; };
      const rounds = cfg.maxIterations ?? 6;
      // The trail shows the work as it happens: what was edited, what the test said, whether it was kept.
      const trail = (list: Array<{ pass: number; say?: string; did?: string[]; accepted: boolean; reason: string; issuesBefore: number; issuesAfter: number | null; ms: number }>) => {
        const p = list[list.length - 1];
        if (!p) return;
        const bits = [p.say, p.did?.length ? `${p.did.length} edit${p.did.length === 1 ? "" : "s"}` : "", p.issuesAfter !== null ? `${p.issuesBefore} to ${p.issuesAfter} problems` : "", p.accepted ? "kept" : `not kept: ${p.reason}`];
        pushStage(artifactId, { id: `polish-${artifactId}-${p.pass}`, label: "Improving the design", status: "done", role: "repairer", ms: p.ms, detail: bits.filter(Boolean).join(" · ").slice(0, 260) });
      };
      const result = await runPolishLoop(
        html,
        {
          // An edit by the reader (or leaving) ends the loop: their version is never overwritten.
          cancelled: () => cancelled() || moved(),
          inspect: (h) => inspectHtml(h, { build: cfg.build ? { ...cfg.build, ...(start.camouflage !== undefined ? { camouflage: start.camouflage } : {}) } : undefined, background: cfg.background, ...(visible ? { width: visible } : {}), code }),
          improve: async ({ html: h, inspection, pass, transcript, uncommitted, refused }) => {
            const r = await post<{ html?: string; changed?: boolean; revert?: boolean; done?: { verdict: "ship" | "stuck"; note?: string }; score?: number; defects?: string[]; say?: string; did?: string[]; failed?: string[]; sighted?: boolean; critic?: string }>({ html: h, issues: inspection.issues.map(({ rule, severity, message, at }) => ({ rule, severity, message, at })), query, iteration: pass, maxIterations: rounds, polish: { shots: inspection.shots, layout: inspection.layout, transcript, uncommitted, refused } });
            if (!r || typeof r !== "object") return null;
            return { ...(r.changed && r.html ? { html: r.html } : {}), ...(r.revert ? { revert: true } : {}), ...(r.done ? { done: r.done } : {}), ...(typeof r.score === "number" ? { score: r.score } : {}), ...(r.defects ? { defects: r.defects } : {}), ...(r.say ? { say: r.say } : {}), ...(r.did ? { did: r.did } : {}), ...(r.failed ? { failed: r.failed } : {}), sighted: r.sighted === true, ...(r.critic ? { critic: r.critic } : {}) };
          },
          judge: async ({ before, after, critic }) => (before.shots.length && after.shots.length ? post({ query, ...(critic ? { critic } : {}), judge: { before: { shots: before.shots, issues: before.issues }, after: { shots: after.shots, issues: after.issues } } }) : null),
          onBetter: (v) => {
            const expected = accepted;
            accepted = v.html;
            // The ref is what `moved` compares with; React state follows in the next render.
            const cur = artifactsRef.current[artifactId];
            if (cur && (cur.html || cur.snapshot) === expected) artifactsRef.current = { ...artifactsRef.current, [artifactId]: { ...cur, html: v.html, snapshot: v.html } };
            setArtifacts((prev) => {
              const now = prev[artifactId];
              if (!now || (now.html || now.snapshot) !== expected) return prev;
              return { ...prev, [artifactId]: { ...now, html: v.html, snapshot: v.html, revision: (now.revision ?? 0) + 1, revisionReason: v.reason, updatedAt: Date.now() } };
            });
          },
          onState: (s) => {
            set({ version: s.version, state: s.state, issues: s.issues, passes: [...s.passes] });
            trail(s.passes);
            if (s.pass > 0) pushStage(artifactId, { id: `polish-${artifactId}-${s.pass}`, label: s.state === "judging" ? "Testing the new version" : "Improving the design", status: "start", role: s.state === "judging" ? "tester" : "repairer" });
          },
        },
        { maxPasses: rounds },
      );
      trail(result.passes);
      if (result.state === "unchecked") return setReviews((prev) => { const { [artifactId]: _x, ...rest } = prev; return rest; });
      set({ version: result.version, state: result.state, issues: result.issues, passes: result.passes, ...(result.rating !== undefined ? { rating: result.rating } : {}), ...(result.version > 1 ? { original: html } : {}) });
      try { cfg.onReviewed?.({ artifactId, query, state: result.state, version: result.version, passes: result.passes }); } catch { /* telemetry never breaks a chat */ }
    },
    [headers, pushStage],
  );

  // The visual review loop. Runs after an answer finishes, one visual at a time, never blocking the chat. The loop itself is `runReviewLoop`.
  const runVisualReview = React.useCallback(
    async (artifactId: string, query: string, cancelled: () => boolean = () => false) => {
      const cfg = reviewRef.current;
      if (!cfg) return;
      const start = artifactsRef.current[artifactId];
      if (!start) return;
      const html = start.html || start.snapshot;
      const is3d = /data-nx3d|class=["'][^"']*\bnx3d\b/.test(html);
      if (is3d && start.source?.template === "scene3d" && start.source.data) return runSceneReview(artifactId, query);
      const game = /<script\b[^>]*\btype\s*=\s*["']?importmap/i.test(html);
      if (!is3d && !game && cfg.design !== false) return runDesignReview(artifactId, query, cancelled);
      const set = (patch: Partial<VisualReviewState> & { version: number; state: VisualReviewState["state"] }) =>
        setReviews((prev) => ({ ...prev, [artifactId]: { issues: prev[artifactId]?.issues ?? [], ...patch } }));
      let accepted = html;
      const result = await runReviewLoop(
        html,
        {
          // 3D scenes are checked from several sides (pixels) but built from data, so they are reported, not rewritten.
          probe: (h) => probeHtml(h, { build: cfg.build, background: cfg.background, clicks: !is3d, thumbs: is3d }),
          repair: async ({ html: h, issues, iteration }) => {
            if (is3d) return null;
            try {
              const res = await fetch(cfg.endpoint, { method: "POST", headers: { "Content-Type": "application/json", ...(headers ?? {}), ...(cfg.headers ?? {}) }, body: JSON.stringify({ html: h, issues, query, iteration, maxIterations: cfg.maxIterations ?? 3 }) });
              if (!res.ok) return null;
              const j = (await res.json()) as { html?: string; changed?: boolean; reason?: string };
              return j.html && j.changed !== false ? { html: j.html, reason: j.reason } : null;
            } catch {
              return null; // offline or rate limited: keep what we have
            }
          },
          onBetter: (v) => {
            const expected = accepted;
            accepted = v.html;
            setArtifacts((prev) => {
              const cur = prev[artifactId];
              if (!cur || (cur.html || cur.snapshot) !== expected) return prev;
              return { ...prev, [artifactId]: { ...cur, html: v.html, snapshot: v.html, revision: v.version, revisionReason: v.reason || cur.revisionReason, updatedAt: Date.now() } };
            });
          },
          onState: (s) => set({ version: s.version, state: s.state, issues: s.issues }),
        },
        { maxIterations: cfg.maxIterations },
      );
      if (result.state === "unchecked") return setReviews((prev) => { const { [artifactId]: _x, ...rest } = prev; return rest; });
      set({ version: result.version, state: result.state, issues: result.issues, ...(result.thumbs ? { thumbs: result.thumbs } : {}) });
    },
    [headers, runDesignReview],
  );

  // The tester-builder loop for a 3D scene: the TESTER opens it in a hidden browser frame (six angles, explode, motion, story); the BUILDER
  // gets the findings and answers with patches that stream into the same visual live; the tester checks again, until it passes or rounds run out.
  /**
   * The 3D tester -> builder loop, as a MEASURED TRIAL (never a blind "fix every round"):
   * 1. Test the scene in a hidden browser frame (six angles, interactions, keyframes).
   * 2. Only ACTIONABLE problems go to the builder: errors and real geometry or motion faults. Framing and colour notes do not (the engine
   *    frames the camera itself), and a catalogue model is never rebuilt.
   * 3. The builder's candidate is checked BEFORE anyone sees it: refused if it is destructive (a part shrunk to a pea, parts gone, the model
   *    smaller) or if, re-tested, it is not strictly better. Only then does it replace the visual.
   * 4. Stop at the first clean test, an "it is right", a refused or unimproved candidate, or the round limit.
   */
  const runSceneReview = React.useCallback(
    async (artifactId: string, query: string) => {
      const cfg = reviewRef.current;
      if (!cfg) return;
      const set = (patch: Partial<VisualReviewState> & { version: number; state: VisualReviewState["state"] }) => setReviews((prev) => ({ ...prev, [artifactId]: { issues: prev[artifactId]?.issues ?? [], ...patch } }));
      const a = artifactsRef.current[artifactId];
      if (!a) return;
      let html = a.html || a.snapshot, spec = a.source?.data as Record<string, unknown> | undefined;
      const catalogue = Boolean(spec && (spec.recipe || spec.asset));
      const rounds = Math.max(0, Math.min(8, cfg.maxIterations ?? 3));
      const ACTIONABLE = /^(3d-failed|3d-blank|3d-paper-thin|3d-static|3d-explode-dead|3d-interaction-error|3d-keyframe-offscreen|3d-keyframe-underground|3d-keyframe-static|runtime-error)$/;
      const actionable = <T extends { rule: string; severity: string }>(list: T[]): T[] => list.filter((i) => i.severity === "error" || ACTIONABLE.test(i.rule));
      const score = (list: Array<{ severity: string }>) => list.reduce((n, i) => n + (i.severity === "error" ? 10 : 1), 0);
      const test = async (doc: string) => probeHtml(doc, { build: cfg.build, background: cfg.background, clicks: false, interact3d: true, thumbs: true });
      let version = 1;
      const t0 = Date.now();
      pushStage(artifactId, { id: `test-${artifactId}-1`, label: "Testing in the browser", status: "start", role: "tester" });
      set({ version, state: "checking" });
      let report = await test(html);
      let issues = (report?.issues ?? []).filter((i) => i.severity !== "info");
      let todo = actionable(issues);
      pushStage(artifactId, { id: `test-${artifactId}-1`, label: "Testing in the browser", status: "done", role: "tester", ms: Date.now() - t0, detail: !report ? "could not open a browser frame" : todo.length ? `${todo.length} to fix: ${todo.map((i) => i.rule).slice(0, 3).join(", ")}` : issues.length ? `passes (${issues.length} note${issues.length === 1 ? "" : "s"})` : "six angles and interactions pass" });
      if (!report) return setReviews((prev) => { const { [artifactId]: _x, ...rest } = prev; return rest; });
      if (!todo.length || catalogue) return set({ version, state: todo.length ? "kept" : "clean", issues: todo, ...(report.thumbs ? { thumbs: report.thumbs } : {}) });
      for (let round = 1; round <= rounds && todo.length; round++) {
        const fid = `fix-${artifactId}-${round}`, f0 = Date.now();
        pushStage(artifactId, { id: fid, label: round === 1 ? "Builder fixing it in place" : `Builder, round ${round}`, status: "start", role: "builder" });
        set({ version: version + 1, state: "fixing", issues: todo });
        type BuilderReply = { verdict?: string; spec?: Record<string, unknown>; html?: string; ops?: unknown[]; report?: Array<{ ok: boolean; message: string }> };
        const r: BuilderReply | null = await fetch(cfg.endpoint, { method: "POST", headers: { "Content-Type": "application/json", ...(headers ?? {}), ...(cfg.headers ?? {}) }, body: JSON.stringify({ scene: spec, sceneId: artifactId, query, issues: todo, iteration: round, maxIterations: rounds, views: (report.thumbs ?? []).slice(0, 1) }) })
          .then(async (res) => (res.ok ? ((await res.json()) as BuilderReply) : null))
          .catch(() => null);
        if (!r || r.verdict !== "fixed" || !r.html || !r.spec) {
          const why = !r ? "the builder could not be reached" : r.verdict === "ok" ? "confirmed it is right" : r.report?.find((x) => !x.ok)?.message ?? "no change";
          pushStage(artifactId, { id: fid, label: round === 1 ? "Builder fixing it in place" : `Builder, round ${round}`, status: r ? "done" : "error", role: "builder", ms: Date.now() - f0, detail: why });
          return set({ version, state: version > 1 ? "improved" : "kept", issues: todo });
        }
        // the trial: re-test the candidate in the hidden frame; it replaces the visual only if it is strictly better
        const next = await test(r.html);
        const nextTodo = actionable((next?.issues ?? []).filter((i) => i.severity !== "info"));
        const better = next && score(nextTodo) < score(todo);
        pushStage(artifactId, { id: fid, label: round === 1 ? "Builder fixing it in place" : `Builder, round ${round}`, status: "done", role: "builder", ms: Date.now() - f0, detail: better ? `fixed ${todo.length - nextTodo.length > 0 ? todo.length - nextTodo.length : "some"} of ${todo.length}, re-tested` : "the fix was not better, so the scene stays as it was" });
        if (!better) return set({ version, state: version > 1 ? "improved" : "kept", issues: todo });
        const expected = html;
        version++;
        html = r.html; spec = r.spec; report = next; issues = (next!.issues ?? []).filter((i) => i.severity !== "info"); todo = nextTodo;
        const newHtml = r.html, newSpec = r.spec, ops = (r.ops ?? []) as NonNullable<HtmlArtifact["live"]>["ops"];
        // the verified change plays out in the visual already on screen: the viewer animates each step, then crossfades to the fixed scene
        setArtifacts((prev) => {
          const cur = prev[artifactId];
          if (!cur || (cur.html || cur.snapshot) !== expected) return prev;
          const live = cur.live ?? { baseHtml: cur.html || cur.snapshot, ops: [] };
          return { ...prev, [artifactId]: { ...cur, html: newHtml, snapshot: newHtml, source: { template: "scene3d", data: newSpec }, live: { baseHtml: live.baseHtml, ops: [...live.ops, ...ops] }, revision: version, revisionReason: "verified fix", updatedAt: Date.now() } };
        });
      }
      set({ version, state: todo.length ? (version > 1 ? "improved" : "kept") : version > 1 ? "improved" : "clean", issues: todo, ...(report?.thumbs ? { thumbs: report.thumbs } : {}) });
    },
    [headers, pushStage],
  );

  // When an answer finishes, check every custom visual, with or without controls (components are deterministic; 3D scenes have their own loop).
  React.useEffect(() => {
    if (status !== "done" || !reviewRef.current) return;
    // The question each visual answers (not just the latest one).
    const queryOf = (id: string): string => {
      const list = messagesRef.current;
      let at = list.findIndex((m) => m.artifactId === id || m.parts?.some((p) => p.type === "ui" && p.artifactId === id));
      if (at < 0) at = list.length;
      for (let i = at - 1; i >= 0; i--) if (list[i]!.role === "user") return list[i]!.content;
      return "";
    };
    const todo = Object.values(artifactsRef.current).filter(
      (a) => a.status === "complete" && !reviewedRef.current.has(a.id) && (!a.source || (a.source?.template === "scene3d" && (reviewRef.current ? reviewRef.current.check3d !== false : false))),
    );
    let cancelled = false;
    const queue = [...todo];
    // Two at a time: quick, without opening a dozen hidden frames at once. A visual counts as reviewed only once its review starts.
    const worker = async () => {
      for (let a = queue.shift(); a && !cancelled; a = queue.shift()) {
        if (reviewedRef.current.has(a.id)) continue;
        reviewedRef.current.add(a.id);
        // A review under way finishes even if the next question is asked; it stops by itself if the visual changes or the chat closes.
        await runVisualReview(a.id, queryOf(a.id), () => !mountedRef.current).catch(() => undefined);
      }
    };
    void worker();
    if (queue.length) void worker();
    return () => {
      cancelled = true;
    };
  }, [status, runVisualReview]);

  const instantiate = React.useCallback(
    (templateId: string, data: unknown, options?: { title?: string }): string | null => {
      const source = templatesRef.current[templateId];
      if (source === undefined) return null;
      const prepared = prepareTemplateData(templateId, Array.isArray(data) ? { items: data } : data);
      if (prepared === null) return null;
      const html = renderTemplate(source, prepared);
      if (!html.trim()) return null;
      const artifactId = createArtifactId();
      const title = options?.title ?? templateId;
      const now = Date.now();
      setArtifacts((prev) => ({
        ...prev,
        [artifactId]: {
          id: artifactId,
          title,
          type: "html",
          html,
          snapshot: html,
          camouflage: true,
          source: { template: templateId, data },
          status: "complete",
          createdAt: now,
          updatedAt: now,
        },
      }));
      const part: MessagePart = { type: "ui", artifactId, title };
      setMessages((prev) => [
        ...prev,
        { id: createMessageId(), role: "assistant", content: "", mode: "flow", artifactId, parts: [part] },
      ]);
      return artifactId;
    },
    [],
  );

  const rerender = React.useCallback((artifactId: string, data: unknown): boolean => {
    const existing = artifactsRef.current[artifactId];
    const templateId = existing?.source?.template;
    const source = templateId ? templatesRef.current[templateId] : undefined;
    if (!existing || !templateId || source === undefined) return false;
    const prepared = prepareTemplateData(templateId, Array.isArray(data) ? { items: data } : data);
    if (prepared === null) return false;
    const html = renderTemplate(source, prepared);
    patchArtifact(artifactId, { html, snapshot: html, source: { template: templateId, data }, status: "complete" });
    return true;
  }, [patchArtifact]);

  const retry = React.useCallback(async () => {
    const last = lastRequestRef.current;
    if (!last || status === "streaming" || status === "submitted") return;
    // Rewind to just before the failed turn (drops the user message and any
    // partial assistant output), then resend it. History never double-counts.
    const current = messagesRef.current;
    let cut = current.length;
    for (let i = current.length - 1; i >= 0; i--) {
      if (current[i]?.role === "user") {
        cut = i;
        break;
      }
    }
    const rewound = current.slice(0, cut);
    messagesRef.current = rewound;
    setMessages(rewound);
    setError(null);
    setStatus("idle");
    await sendMessage(last.text, last.overrides);
  }, [status, sendMessage]);

  return {
    messages,
    artifacts,
    status,
    quiet,
    mode,
    error,
    plan,
    review,
    reviews,
    stages,
    run,
    runCommand,
    templates,
    instantiate,
    rerender,
    sendMessage,
    retry,
    reset,
    stop,
  };
}
