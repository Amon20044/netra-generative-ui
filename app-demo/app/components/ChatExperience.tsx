"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { chatStoreFor } from "../lib/chatStore";
import { deviceId, listCloudChats, loadCloudChat, syncSession } from "../lib/cloud-sync";
import { MotionControl } from "netra-engine/client";
import { Sidebar } from "./Sidebar";
import { LiveChat, type ChatCost } from "./LiveChat";
import { ProviderModal } from "./ProviderModal";
import { UnlockGate } from "./UnlockGate";
import {
  deriveTitle,
  displayNameForProvider,
  greetingForNow,
  loadProvider,
  newId,
  saveProvider,
  type ChatMessage,
  type ChatSession,
  type ProviderConfig,
} from "../lib/sessions";
import { canGenerate } from "../lib/connection";
import { useSharedAccess } from "../lib/use-shared-access";
import { useBoardTheme } from "./ThemeControls";
import type { HtmlArtifact } from "netra-engine/client";

/** Each saved chat has its own address: /demo/<id>. A fresh chat is /demo until its first message is saved. */
const CHAT_BASE = "/demo";
const pathFor = (id: string | null) => (id ? `${CHAT_BASE}/${encodeURIComponent(id)}` : CHAT_BASE);
function idFromPath(pathname: string): string | null {
  const m = new RegExp(`^${CHAT_BASE}/([^/?#]+)`).exec(pathname);
  return m ? decodeURIComponent(m[1]) : null;
}
function setUrl(id: string | null, push = false) {
  if (typeof window === "undefined") return;
  const url = pathFor(id);
  if (window.location.pathname === url) return;
  window.history[push ? "pushState" : "replaceState"](window.history.state, "", url);
}

export function ChatExperience({ initialId, accountId }: { initialId?: string; accountId?: string } = {}) {
  const { loadAllSessions, putSession, deleteStoredSession, pruneSessions } = useMemo(
    () => chatStoreFor(accountId),
    [accountId],
  );
  const accountHeaders = useMemo<Record<string, string>>(
    () => (accountId ? { "X-Netra-Account": accountId } : Object.create(null)),
    [accountId],
  );
  const [mounted, setMounted] = useState(false);
  const { mode: chatTheme, toggleMode: toggleChatTheme } = useBoardTheme();
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [providerConfig, setProviderConfig] = useState<ProviderConfig | null>(null);
  const [activeId, setActiveId] = useState("");
  const busyRef = useRef(new Set<string>());
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [reloads, setReloads] = useState<Record<string, number>>({});
  const removed = useRef(new Set<string>());
  const markBusy = useCallback((id: string, busy: boolean) => {
    if (busyRef.current.has(id) === busy) return;
    if (busy) busyRef.current.add(id);
    else busyRef.current.delete(id);
    setBusyIds(new Set(busyRef.current));
  }, []);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const { shared, refresh: refreshShared } = useSharedAccess();
  const [cost, setCost] = useState<ChatCost | null>(null);

  const sessionsRef = useRef<ChatSession[]>([]);
  const activeRef = useRef("");
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setProviderConfig(loadProvider(accountId));
    setSidebarOpen(window.innerWidth >= 1024);
    let cancelled = false;
    let refresh: (() => void) | undefined;
    void loadAllSessions().then((loaded) => {
      if (cancelled) return;
      sessionsRef.current = loaded;
      setSessions(loaded);
      const wanted = initialId ?? idFromPath(window.location.pathname);
      const found = wanted ? loaded.find((x) => x.id === wanted) : undefined;
      const resume = found ? found.id : newId();
      if (!found && !wanted) setUrl(null);
      activeRef.current = resume;
      setActiveId(resume);

      setMounted(true);
      void pruneSessions(loaded);
      let syncing = false;
      const restore = async () => {
        if (cancelled || syncing || document.hidden) return;
        syncing = true;
        try {
          const cloud = await listCloudChats(accountHeaders);
          if (cancelled) return;
          const waitingForLink = !!wanted && !found && activeRef.current === resume;
          if (waitingForLink && !cloud?.some((c) => c.id === wanted)) setUrl(null);
          if (!cloud) return;
          const local = new Map(sessionsRef.current.map((x) => [x.id, x]));
          const newer = cloud
            .filter((c) => {
              const l = local.get(c.id);
              return !l || c.updatedAt > l.updatedAt;
            })
            .sort((a, b) => Number(b.id === wanted) - Number(a.id === wanted));
          const restoreNext = async () => {
            while (!cancelled && newer.length) {
              const c = newer.shift()!;
              if (inFlight.current.has(c.id) || cloudDirty.current.has(c.id) || dirty.current.has(c.id)) continue;
              if (cancelled || busyRef.current.has(c.id)) continue;
              const full = await loadCloudChat(c.id, accountHeaders);
              if (!full || cancelled || busyRef.current.has(c.id)) continue;
              const current = sessionsRef.current.find((x) => x.id === c.id);
              if (
                full.id !== c.id ||
                removed.current.has(c.id) ||
                (current && (current !== local.get(c.id) || current.updatedAt >= full.updatedAt))
              )
                continue;
              const others = sessionsRef.current.filter((x) => x.id !== full.id);
              sessionsRef.current = [full, ...others].sort((a, b) => b.updatedAt - a.updatedAt);
              setSessions(sessionsRef.current);
              void putSession(full);
              if (full.id === activeRef.current) setReloads((r) => ({ ...r, [full.id]: (r[full.id] ?? 0) + 1 }));
              if (
                waitingForLink &&
                wanted === full.id &&
                activeRef.current === resume &&
                !busyRef.current.has(resume) &&
                !sessionsRef.current.some((x) => x.id === resume)
              ) {
                activeRef.current = full.id;
                setActiveId(full.id);
              }
            }
          };
          await Promise.all(Array.from({ length: 3 }, restoreNext));
        } finally {
          syncing = false;
        }
      };
      refresh = () => {
        if (!document.hidden) void restore();
      };
      document.addEventListener("visibilitychange", refresh);
      window.addEventListener("online", refresh);
      void restore();
    });
    return () => {
      cancelled = true;
      if (refresh) {
        document.removeEventListener("visibilitychange", refresh);
        window.removeEventListener("online", refresh);
      }
      if (flushTimer.current) clearTimeout(flushTimer.current);
    };
  }, [initialId, accountId, accountHeaders, loadAllSessions, putSession, pruneSessions]);

  const dirty = useRef<Set<string>>(new Set());
  const cloudDirty = useRef<Set<string>>(new Set());
  const cloudTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(new Set<string>());
  const syncCloud = useCallback(
    function syncCloud() {
      if (cloudTimer.current) clearTimeout(cloudTimer.current);
      cloudTimer.current = null;
      const ids = [...cloudDirty.current];
      cloudDirty.current.clear();
      for (const id of ids) {
        const s = sessionsRef.current.find((x) => x.id === id);
        if (!s || !s.messages.length) continue;
        if (inFlight.current.has(id)) {
          cloudDirty.current.add(id);
          continue;
        }
        inFlight.current.add(id);
        void syncSession(s, accountHeaders)
          .catch(() => "failed")
          .then((r) => {
            inFlight.current.delete(id);
            if (removed.current.has(id)) return;
            if (r !== "saved") cloudDirty.current.add(id);
            else if (cloudDirty.current.has(id) && !cloudTimer.current) cloudTimer.current = setTimeout(syncCloud, 250);
          });
      }
    },
    [accountHeaders],
  );
  const commit = useCallback(() => {
    const snapshot = [...sessionsRef.current];
    setSessions(snapshot);
    for (const id of dirty.current) {
      const s = snapshot.find((x) => x.id === id);
      if (s) {
        void putSession(s);
        cloudDirty.current.add(id);
      }
    }
    dirty.current.clear();
    if (cloudDirty.current.size && !cloudTimer.current) cloudTimer.current = setTimeout(syncCloud, 1100);
  }, [syncCloud, putSession]);
  useEffect(() => {
    const flush = () => {
      if (flushTimer.current) {
        clearTimeout(flushTimer.current);
        flushTimer.current = null;
      }
      commit();
      syncCloud();
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("online", flush);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("online", flush);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [commit, syncCloud]);

  const onPersist = useCallback(
    (id: string, messages: ChatMessage[], artifacts: Record<string, HtmlArtifact>) => {
      if (removed.current.has(id)) return;
      const now = Date.now();
      const prev = sessionsRef.current;
      const existing = prev.find((s) => s.id === id);
      const session: ChatSession = {
        id,
        title: deriveTitle(messages),
        messages,
        artifacts,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      sessionsRef.current = [session, ...prev.filter((s) => s.id !== id)];
      dirty.current.add(id);
      if (!existing && id === activeRef.current) setUrl(id);
      if (!flushTimer.current) {
        flushTimer.current = setTimeout(() => {
          flushTimer.current = null;
          commit();
        }, 600);
      }
    },
    [commit],
  );

  const closeOnMobile = useCallback(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) setSidebarOpen(false);
  }, []);

  const newChat = useCallback(
    (push = true) => {
      commit();
      const id = newId();
      activeRef.current = id;
      setActiveId(id);

      setUrl(null, push);
      setPendingPrompt(null);
      closeOnMobile();
    },
    [closeOnMobile, commit],
  );

  const selectSession = useCallback(
    (id: string, push = true) => {
      if (activeRef.current === id) {
        closeOnMobile();
        return;
      }
      commit();
      setPendingPrompt(null);
      setModalOpen(false);
      activeRef.current = id;
      setActiveId(id);

      setUrl(id, push);
      closeOnMobile();
    },
    [closeOnMobile, commit],
  );

  useEffect(() => {
    const onPop = () => {
      const id = idFromPath(window.location.pathname);
      if (id && sessionsRef.current.some((x) => x.id === id)) selectSession(id, false);
      else if (!id) newChat(false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [selectSession, newChat]);

  const deleteSession = useCallback(
    (id: string) => {
      removed.current.add(id);
      markBusy(id, false);
      dirty.current.delete(id);
      cloudDirty.current.delete(id);
      sessionsRef.current = sessionsRef.current.filter((s) => s.id !== id);
      void deleteStoredSession(id);
      const headers = accountId ? accountHeaders : { "X-Device-Id": deviceId() };
      void fetch("/api/chats/" + encodeURIComponent(id), { method: "DELETE", headers }).catch(() => {});
      commit();
      if (id === activeId) {
        setPendingPrompt(null);
        const next = newId();
        activeRef.current = next;
        setActiveId(next);

        setUrl(null);
      }
    },
    [commit, activeId, markBusy, deleteStoredSession, accountId, accountHeaders],
  );

  const requestProvider = useCallback((prompt: string) => {
    setPendingPrompt(prompt);
    setModalOpen(true);
  }, []);

  const onConnected = useCallback(
    (config: ProviderConfig) => {
      saveProvider(config, accountId);
      setProviderConfig(config);
      setModalOpen(false);
    },
    [accountId],
  );

  const onModelChange = useCallback(
    (modelId: string) => {
      setProviderConfig((current) => {
        if (!current) return current;
        const next = { ...current, modelId };
        saveProvider(next, accountId);
        return next;
      });
    },
    [accountId],
  );

  const onAutoSendConsumed = useCallback(() => setPendingPrompt(null), []);

  // Touch swipe gestures on phones/tablets: swipe right from left edge opens drawer; swipe left closes it.
  const onTouchStart = (e: React.TouchEvent) => {
    if (window.innerWidth >= 1024 || e.touches.length !== 1) return;
    const t = e.touches[0]!;
    if (!sidebarOpen && t.clientX > 30) return;
    swipeStart.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || window.innerWidth >= 1024 || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0]!;
    const dx = t.clientX - start.x;
    const dy = Math.abs(t.clientY - start.y);
    if (dy > 60) return;
    if (!sidebarOpen && dx > 56) setSidebarOpen(true);
    else if (sidebarOpen && dx < -56) setSidebarOpen(false);
  };

  if (!mounted) {
    return <div className="bui-root relative h-[100dvh] w-full overflow-hidden" data-bui-theme={chatTheme} />;
  }

  const providerReady = canGenerate(providerConfig, shared);

  const userName = displayNameForProvider(providerConfig);
  const greeting = greetingForNow();

  return (
    <div
      className="bui-root relative flex min-h-[100dvh] w-full"
      data-bui-theme={chatTheme}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <div className="fixed right-3 top-3 z-40 flex items-center gap-2 text-[12.5px] text-[var(--bui-ink-2)]">
        {shared?.unlimited && cost && cost.answers > 0 ? <CostPill cost={cost} /> : null}
        <MotionControl />
      </div>

      <div className="relative z-10 flex w-full">
        <Sidebar
          sessions={sessions}
          busyIds={busyIds}
          viewingId={activeId}
          open={sidebarOpen}
          chatTheme={chatTheme}
          onToggleTheme={toggleChatTheme}
          onSelect={(id) => selectSession(id)}
          onNew={() => newChat()}
          onDelete={deleteSession}
          onToggle={() => setSidebarOpen(false)}
          onConfigure={() => setModalOpen(true)}
        />

        {sidebarOpen ? (
          <button
            type="button"
            aria-label="Close sidebar"
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 z-30 bg-black/45 backdrop-blur-[2px] lg:hidden"
          />
        ) : null}

        <main className="relative flex min-h-[100dvh] min-w-0 flex-1 flex-col bg-[var(--bui-page)]">
          {/* Mobile top fade strip when sidebar is closed */}
          {!sidebarOpen ? (
            <div
              aria-hidden
              className="pointer-events-none fixed inset-x-0 top-0 z-30 h-14 lg:hidden"
              style={{ background: "linear-gradient(to bottom, var(--bui-page) 55%, transparent)" }}
            />
          ) : null}
          {!sidebarOpen ? (
            <div className="fixed left-3 top-3 z-40 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="grid h-9 w-9 place-items-center rounded-[10px] bg-[var(--bui-surface)] text-[var(--bui-ink-2)] transition-colors hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
                style={{ boxShadow: "var(--bui-shadow-btn)" }}
                title="Show sidebar"
                aria-label="Show sidebar"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M9 4v16" />
                </svg>
              </button>
              <button
                type="button"
                onClick={toggleChatTheme}
                className="grid h-9 w-9 place-items-center rounded-[10px] bg-[var(--bui-surface)] text-[var(--bui-ink-2)] transition-colors hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
                style={{ boxShadow: "var(--bui-shadow-btn)" }}
                title={chatTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                aria-label={chatTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              >
                {chatTheme === "dark" ? (
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden
                  >
                    <circle cx="12" cy="12" r="4" />
                    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                  </svg>
                ) : (
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden
                  >
                    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                  </svg>
                )}
              </button>
            </div>
          ) : null}

          {/* An in-flight stream owns its session until completion, even when another row is open. */}
          {[...new Set([activeId, ...busyIds])].map((id) => {
            const visible = id === activeId;
            return (
              <div key={id + ":" + (reloads[id] ?? 0)} hidden={!visible}>
                <LiveChat
                  accountId={accountId}
                  sessionId={id}
                  visible={visible}
                  onBusyChange={(busy) => markBusy(id, busy)}
                  initialMessages={sessions.find((x) => x.id === id)?.messages}
                  onCost={visible ? setCost : undefined}
                  initialArtifacts={sessions.find((x) => x.id === id)?.artifacts}
                  providerConfig={providerConfig}
                  providerReady={providerReady}
                  shared={shared}
                  onUsed={refreshShared}
                  greeting={greeting}
                  userName={userName}
                  autoSend={visible ? pendingPrompt : null}
                  onPersist={onPersist}
                  onRequestProvider={(text) => {
                    if (activeRef.current === id) requestProvider(text);
                  }}
                  onConfigure={() => setModalOpen(true)}
                  onModelChange={onModelChange}
                  onAutoSendConsumed={onAutoSendConsumed}
                />
              </div>
            );
          })}
        </main>
      </div>

      <UnlockGate unlimited={Boolean(shared?.unlimited)} onChange={refreshShared} />

      <ProviderModal
        open={modalOpen}
        initial={providerConfig}
        pendingPrompt={pendingPrompt ?? undefined}
        shared={shared}
        onCancel={() => {
          setModalOpen(false);
          setPendingPrompt(null);
        }}
        onConnected={onConnected}
      />
    </div>
  );
}

const usd = (v: number) => (v === 0 ? "$0" : v < 0.01 ? `$${v.toFixed(4)}` : `$${v.toFixed(3)}`);

function CostPill({ cost }: { cost: ChatCost }) {
  const title = `Latest answer ${usd(cost.turn)} · this chat ${usd(cost.session)} over ${cost.answers} answer${cost.answers === 1 ? "" : "s"}\n${cost.tokens.toLocaleString()} tokens in ${cost.calls} model call${cost.calls === 1 ? "" : "s"}${cost.model ? ` · ${cost.model}` : ""}${cost.allowance ? `\nGo plan allowance used: ${usd(cost.allowance)}` : ""}\nList price, priced per model by the gateway.`;
  return (
    <div
      title={title}
      className="flex h-8 items-center gap-2 rounded-[9px] bg-[var(--bui-surface)] px-2.5 tabular-nums text-[12px]"
      style={{ boxShadow: "var(--bui-shadow-btn)" }}
      aria-label={`Cost: latest answer ${usd(cost.turn)}, this chat ${usd(cost.session)}`}
    >
      <span className="text-[var(--bui-ink-3)]">Turn</span>
      <span className="font-medium text-[var(--bui-ink)]">{usd(cost.turn)}</span>
      <span className="h-3 w-px bg-[var(--bui-line)]" aria-hidden />
      <span className="text-[var(--bui-ink-3)]">Chat</span>
      <span className="font-medium text-[var(--bui-ink)]">{usd(cost.session)}</span>
    </div>
  );
}
