"use client";

import { useMemo, useState } from "react";
import { filterChats } from "../lib/chat-history";
import Link from "next/link";
import { NetraLogo } from "./NetraLogo";
import type { ChatSession } from "../lib/sessions";
import type { SiteMode } from "../lib/theme";

interface SidebarProps {
  sessions: ChatSession[];
  /** The chat whose answer is still streaming: its row shows a live indicator. */
  busyIds: ReadonlySet<string>;
  viewingId: string;
  open: boolean;
  chatTheme: SiteMode;
  onToggleTheme: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onToggle: () => void;
  onConfigure?: () => void;
}

function timeAgo(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? "yesterday" : `${d}d ago`;
}

export function Sidebar({
  sessions,
  busyIds,
  viewingId,
  open,
  chatTheme,
  onToggleTheme,
  onSelect,
  onNew,
  onDelete,
  onToggle,
  onConfigure,
}: SidebarProps) {
  const [query, setQuery] = useState("");
  const [chatsExpanded, setChatsExpanded] = useState(true);

  const visibleSessions = useMemo(() => filterChats(sessions, query), [sessions, query]);

  return (
    <aside
      aria-label="Chat sidebar"
      className={`fixed inset-y-0 left-0 z-40 flex h-[100dvh] w-[272px] max-w-[84vw] shrink-0 flex-col overflow-hidden transition-transform duration-200 ease-out lg:sticky lg:top-0 lg:z-auto lg:max-w-none lg:transition-[width] ${
        open ? "translate-x-0 lg:w-[272px]" : "-translate-x-full lg:w-0 lg:translate-x-0"
      }`}
    >
      <div
        className="flex h-full w-[272px] max-w-[84vw] flex-col border-r border-[var(--bui-line)] bg-[var(--bui-canvas)] p-2.5 lg:max-w-none"
      >
        {/* Workspace header */}
        <div className="flex items-center gap-2 px-1.5 pb-2 pt-1">
          <Link
            href="/"
            className="flex items-center gap-2 rounded-[10px] px-1 py-1 text-[var(--bui-ink)] transition-colors hover:bg-[var(--bui-hover)]"
            aria-label="Netra home"
          >
            <NetraLogo size={26} title="" />
            <span className="text-[14.5px] font-semibold tracking-[-0.015em]">Netra</span>
          </Link>

          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleTheme}
              title={chatTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              aria-label={chatTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="grid h-8 w-8 place-items-center rounded-[9px] text-[var(--bui-ink-2)] transition-colors hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
            >
              {chatTheme === "dark" ? (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
              ) : (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>
            <button
              type="button"
              onClick={onToggle}
              className="grid h-8 w-8 place-items-center rounded-[9px] text-[var(--bui-ink-2)] transition-colors hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
              title="Hide sidebar"
              aria-label="Hide sidebar"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M9 4v16" />
              </svg>
            </button>
          </div>
        </div>

        {/* New chat primary pill */}
        <button
          type="button"
          onClick={onNew}
          className="board-btn board-btn-primary netra-new-chat"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden>
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span>New chat</span>
        </button>

        {/* Quiet workspace links */}
        <nav aria-label="Workspace links" className="mb-2.5 grid gap-0.5 border-b border-[var(--bui-line-soft)] pb-2.5">
          <Link
            href="/ui"
            className="flex h-8 items-center gap-2.5 rounded-[9px] px-2.5 text-[13px] font-medium text-[var(--bui-ink-2)] transition-colors hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
            </svg>
            Components
          </Link>
          <Link
            href="/docs"
            className="flex h-8 items-center gap-2.5 rounded-[9px] px-2.5 text-[13px] font-medium text-[var(--bui-ink-2)] transition-colors hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
            </svg>
            Documentation
          </Link>
          {onConfigure ? (
            <button
              type="button"
              onClick={onConfigure}
              className="flex h-8 w-full items-center gap-2.5 rounded-[9px] px-2.5 text-left text-[13px] font-medium text-[var(--bui-ink-2)] transition-colors hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4" />
                <path d="m21 2-9.6 9.6" />
                <circle cx="7.5" cy="15.5" r="5.5" />
              </svg>
              Model keys
            </button>
          ) : null}
        </nav>

        {/* Chats section header + inline filter */}
        <button
          type="button"
          onClick={() => setChatsExpanded((v) => !v)}
          aria-expanded={chatsExpanded}
          className="mb-1.5 flex items-center justify-between rounded-[8px] px-2 py-1 text-[11.5px] font-medium text-[var(--bui-ink-3)] transition-colors hover:text-[var(--bui-ink-2)]"
        >
          <span>Recent chats{sessions.length > 0 ? ` (${sessions.length})` : ""}</span>
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
            className={`transition-transform ${chatsExpanded ? "rotate-0" : "-rotate-90"}`}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>

        {chatsExpanded && (sessions.length > 0 || query.length > 0) ? (
          <div className="mb-2 px-0.5">
            <label className="flex h-8 items-center gap-2 rounded-[9px] border border-[var(--bui-line)] bg-[var(--bui-inset)] px-2.5 text-[12.5px] text-[var(--bui-ink-2)]" style={{ boxShadow: "var(--bui-shadow-inset-field)" }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search chats and replies"
                aria-label="Filter chats"
                className="min-w-0 flex-1 bg-transparent text-[var(--bui-ink)] outline-none placeholder:text-[var(--bui-ink-3)]"
              />
            </label>
          </div>
        ) : null}

        {/* Scrollable chat list */}
        <div className="-mr-1 flex-1 space-y-0.5 overflow-y-auto pr-1">
          {!chatsExpanded ? null : visibleSessions.length === 0 ? (
            <div className="px-2.5 py-5 text-[12.5px] leading-relaxed text-[var(--bui-ink-3)]">
              {sessions.length === 0
                ? "Your conversations will appear here."
                : "No chats match that filter."}
            </div>
          ) : (
            visibleSessions.map((s) => {
              const selected = s.id === viewingId;
              const isBusy = busyIds.has(s.id);
              return (
                <div
                  key={s.id}
                  role="button"
                  aria-current={selected ? "page" : undefined}
                  data-chat-id={s.id}
                  tabIndex={0}
                  onClick={() => onSelect(s.id)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      onSelect(s.id);
                    }
                  }}
                  className={`group flex cursor-pointer items-center gap-2 rounded-[10px] px-2.5 py-2 transition-colors ${
                    selected
                      ? "bg-[var(--bui-hover-2)] text-[var(--bui-ink)]"
                      : "text-[var(--bui-ink-2)] hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {isBusy ? (
                        <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[var(--bui-accent)]" role="status" aria-label="Answering" />
                      ) : null}
                      <span className="truncate text-[13px] font-medium">{s.title}</span>
                    </div>
                    <span className="text-[11px] text-[var(--bui-ink-3)]">
                      {isBusy ? "Answering..." : timeAgo(s.updatedAt)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(s.id);
                    }}
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-[7px] text-[var(--bui-ink-3)] opacity-70 transition-opacity hover:bg-[var(--bui-red-tint)] hover:text-[var(--bui-red)] focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                    title="Delete chat"
                    aria-label={`Delete chat ${s.title}`}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    </svg>
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Quiet status footer */}
        <div className="mt-2 flex items-center justify-between border-t border-[var(--bui-line-soft)] px-2 pt-2.5 text-[11.5px] text-[var(--bui-ink-3)]">
          <Link href="/account">My account</Link>
          <Link href="/" className="transition-colors hover:text-[var(--bui-ink-2)]">
            Home
          </Link>
        </div>
      </div>
    </aside>
  );
}
