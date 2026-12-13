"use client";

import { ChatMessageRow } from "./ChatMessageRow";
import { CHAT_THEMES, type SiteMode } from "../lib/theme";
import type { ChatSession } from "../lib/sessions";

interface StaticChatProps {
  session: ChatSession;
  chatTheme?: SiteMode;
  onContinue: () => void;
}

/** Read-only viewer for a saved chat in Beautiful UI style. */
export function StaticChat({ session, chatTheme = "dark", onContinue }: StaticChatProps) {
  return (
    <div className="flex min-h-[100dvh] flex-col">
      <div
        className="sticky top-3 z-20 mx-auto hidden w-[calc(100%-2rem)] max-w-[48rem] flex-wrap items-center gap-2 rounded-[14px] bg-[var(--bui-surface)] px-3.5 py-2.5 lg:flex"
        style={{ boxShadow: "var(--bui-shadow-card)" }}
      >
        <span className="rounded-[7px] bg-[var(--bui-inset)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--bui-ink-2)]" style={{ boxShadow: "var(--bui-shadow-hairline)" }}>
          Saved chat
        </span>
        <span className="truncate text-[13px] text-[var(--bui-ink-2)]">{session.title}</span>
        <button
          type="button"
          onClick={onContinue}
          className="ml-auto h-8 rounded-[9px] bg-[var(--bui-ink)] px-3 text-[12.5px] font-medium text-[var(--bui-page)] transition-opacity hover:opacity-85"
        >
          New chat
        </button>
      </div>

      <div className="mx-auto w-full max-w-[48rem] flex-1 px-3 pb-10 pt-16 sm:px-5 lg:pt-6">
        {session.messages.map((message) => (
          <ChatMessageRow
            key={message.id}
            message={message}
            artifact={message.artifactId ? session.artifacts[message.artifactId] : undefined}
            artifactTheme={CHAT_THEMES[chatTheme]}
          />
        ))}
      </div>
    </div>
  );
}
