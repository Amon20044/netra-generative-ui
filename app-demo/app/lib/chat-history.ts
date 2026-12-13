import type { ChatSession } from "./sessions";

// Session objects are immutable snapshots. Switching the selected row or typing
// another letter should never need to reopen IndexedDB or scan raw HTML.
const searchCache = new WeakMap<ChatSession, string>();
const fold = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

export function filterChats(sessions: ChatSession[], query: string): ChatSession[] {
  const words = fold(query).split(" ").filter(Boolean);
  if (!words.length) return sessions;
  return sessions.filter((chat) => {
    let text = searchCache.get(chat);
    if (text === undefined) {
      const pieces = [chat.title];
      for (const m of chat.messages) {
        if (m.content) pieces.push(m.content);
        for (const part of m.parts ?? []) {
          if (part.type === "text") pieces.push(part.text);
          else if (part.title) pieces.push(part.title);
        }
      }
      for (const artifact of Object.values(chat.artifacts ?? {})) if (artifact.title) pieces.push(artifact.title);
      text = fold(pieces.join(" "));
      searchCache.set(chat, text);
    }
    return words.every((word) => text.includes(word));
  });
}
