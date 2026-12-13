import { DatabaseSync } from 'node:sqlite';
import { cloudBindings, setCloudBindings, type D1Like, type D1Statement, type R2Like, type EmailMessage } from '../app/lib/cloud-db.ts';
function d1(): D1Like {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql: string, values: unknown[] = []): D1Statement => ({
    bind: (...v: unknown[]) => stmt(sql, v),
    first: async <T,>() => (db.prepare(sql).get(...(values as never[])) as T) ?? null,
    all: async <T,>() => ({ results: db.prepare(sql).all(...(values as never[])) as T[], success: true }),
    run: async () => { const r = db.prepare(sql).run(...(values as never[])); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
  });
  return {
    prepare: (sql) => stmt(sql),
    batch: async (statements) => {
      db.exec('BEGIN');
      try { const out = []; for (const s of statements) out.push(await s.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}
function r2() {
  const store = new Map<string, string>();
  const bucket: R2Like = {
    head: async (k) => (store.has(k) ? { size: Buffer.byteLength(store.get(k)!) } : null),
    get: async (k) => (store.has(k) ? { size: Buffer.byteLength(store.get(k)!), text: async () => store.get(k)!, arrayBuffer: async () => new TextEncoder().encode(store.get(k)!).buffer as ArrayBuffer } : null),
    put: async (k, v) => { store.set(k, typeof v === 'string' ? v : new TextDecoder().decode(v as ArrayBuffer)); },
    delete: async (keys) => { for (const k of [keys].flat()) store.delete(k); },
  };
  return { bucket, store };
}

export async function setup() {
  const sent: EmailMessage[] = [];
  const { bucket, store } = r2();
  const db = d1();
  setCloudBindings({ db, bucket, email: { send: async (m) => { sent.push(m); return { messageId: `<${sent.length}@test>` }; } } });
  await cloudBindings(); // applies the schema, as every request path does first
  return { db, bucket, store, sent };
}
