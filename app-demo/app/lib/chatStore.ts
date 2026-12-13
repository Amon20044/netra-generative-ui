import type { ChatSession } from "./sessions";

/**
 * Durable chat storage. IndexedDB (hundreds of MB, survives closing the browser, never blocks the page), with a one-time migration from the old
 * localStorage key and a localStorage fallback where IndexedDB is unavailable (private mode in some browsers). Every write stores the whole
 * session (messages, visuals, component data, 3D scenes, revisions) so a reopened chat is exactly what was left, and it can be continued.
 */
/** A session as stored: live-build steps are session-only (a restored scene renders from its finished html). */
export function slimSession(s: ChatSession): ChatSession {
  const artifacts = Object.fromEntries(
    Object.entries(s.artifacts ?? {}).map(([id, a]) => {
      const { live: _live, ...rest } = a as typeof a & { live?: unknown };
      void _live;
      return [id, rest];
    }),
  );
  return { ...s, artifacts } as ChatSession;
}

export function chatStoreFor(accountId?: string) {
  const suffix = accountId ? "." + accountId : "";
  const DB = "netra" + suffix;
  const STORE = "sessions";
  const LEGACY_KEY = "netra.sessions.v1" + suffix;
  const MAX_SESSIONS = accountId ? 500 : 200;

  let dbPromise: Promise<IDBDatabase | null> | null = null;

  function openDb(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    return (dbPromise ??= new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    }));
  }

  const tx = <T>(
    db: IDBDatabase,
    mode: IDBTransactionMode,
    fn: (s: IDBObjectStore) => IDBRequest<T> | void,
  ): Promise<T | undefined> =>
    new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const r = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(r ? r.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });

  function readLegacy(): ChatSession[] {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem(LEGACY_KEY) : null;
      const parsed = raw ? (JSON.parse(raw) as ChatSession[]) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async function loadAllSessions(): Promise<ChatSession[]> {
    const db = await openDb();
    if (!db) return readLegacy().sort((a, b) => b.updatedAt - a.updatedAt);
    try {
      let list = ((await tx<ChatSession[]>(db, "readonly", (s) => s.getAll())) ?? []).filter(
        (x) => x && typeof x.id === "string",
      );
      // one-time migration from the localStorage era
      const legacy = readLegacy();
      if (legacy.length) {
        const have = new Set(list.map((x) => x.id));
        const fresh = legacy.filter((x) => !have.has(x.id));
        if (fresh.length)
          await tx(db, "readwrite", (s) => {
            for (const x of fresh) s.put(slimSession(x));
          });
        list = [...list, ...fresh];
        try {
          localStorage.removeItem(LEGACY_KEY);
        } catch {
          /* fine */
        }
      }
      return list.sort((a, b) => b.updatedAt - a.updatedAt);
    } catch {
      return readLegacy();
    }
  }

  async function putSession(session: ChatSession): Promise<void> {
    const db = await openDb();
    const slim = slimSession(session);
    if (!db) {
      try {
        const all = readLegacy().filter((x) => x.id !== slim.id);
        localStorage.setItem(LEGACY_KEY, JSON.stringify([slim, ...all].slice(0, 30)));
      } catch {
        /* quota: nothing more to do */
      }
      return;
    }
    try {
      await tx(db, "readwrite", (s) => s.put(slim));
    } catch {
      /* a failed write never breaks the chat */
    }
  }

  async function deleteStoredSession(id: string): Promise<void> {
    const db = await openDb();
    if (!db) {
      try {
        localStorage.setItem(LEGACY_KEY, JSON.stringify(readLegacy().filter((x) => x.id !== id)));
      } catch {
        /* fine */
      }
      return;
    }
    try {
      await tx(db, "readwrite", (s) => s.delete(id));
    } catch {
      /* fine */
    }
  }

  /** Keep the store bounded: the oldest sessions beyond the cap are removed. */
  async function pruneSessions(list: ChatSession[]): Promise<void> {
    if (list.length <= MAX_SESSIONS) return;
    for (const s of [...list].sort((a, b) => b.updatedAt - a.updatedAt).slice(MAX_SESSIONS))
      await deleteStoredSession(s.id);
  }

  return { loadAllSessions, putSession, deleteStoredSession, pruneSessions };
}
