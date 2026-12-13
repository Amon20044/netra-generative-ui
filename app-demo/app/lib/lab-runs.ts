import type { DatabaseSync } from 'node:sqlite';
import { createNetraOpenUI, writeOpenUIRun, type OpenUIStatus } from 'netra-engine/openui';

interface Run {
  abort: AbortController;
  listeners: Set<() => void>;
  status: OpenUIStatus | 'running';
  expires: number;
}
interface LabState { db: DatabaseSync; jobs: Map<string, Run> }
const shared = globalThis as typeof globalThis & { netraLab?: LabState };

// Store only generated deltas and lifecycle metadata. Never persist the prompt or credentials.
const ttl = 24*60*60_000;
// Production workers inject their own asynchronous writer in a queue consumer.
function state() {
  if (!shared.netraLab) {
    const sqlite = process.getBuiltinModule('node:sqlite');
    if (!sqlite) throw new Error('Local replay requires Node with SQLite.');
    const fs = process.getBuiltinModule('node:fs');
    const path = process.getBuiltinModule('node:path');
    const os = process.getBuiltinModule('node:os');
    const folder = process.env.NETRA_LAB_DIR || path.join(os.homedir(),'.netra','lab');
    const memory = process.env.NODE_ENV === 'test' || process.env.NODE_TEST_CONTEXT && !process.env.NETRA_LAB_DIR;
    if (!memory) fs.mkdirSync(folder,{recursive:true,mode:0o700});
    const file = path.join(folder,'lessons.sqlite');
    if (!memory) fs.closeSync(fs.openSync(file,'a',0o600));
    const db = new sqlite.DatabaseSync(memory ? ':memory:' : file);
    db.exec(`PRAGMA busy_timeout=3000;
      PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,status TEXT,validation TEXT,expires INTEGER);
      CREATE TABLE IF NOT EXISTS chunks (id TEXT REFERENCES runs(id) ON DELETE CASCADE, seq INTEGER, delta TEXT NOT NULL, PRIMARY KEY (id,seq)) WITHOUT ROWID;`);
    const jobs = new Map<string,Run>();
    for (const row of db.prepare('SELECT * FROM runs WHERE expires>?').all(Date.now())) {
      // Never restart a model after process loss. Return committed bytes for client verification.
      jobs.set(String(row.id), {abort:new AbortController(),listeners:new Set(),status:row.status==='running'?'invalid':row.status as OpenUIStatus, expires:Number(row.expires)});
    }
    shared.netraLab = {db,jobs};
  }
  const { db, jobs } = shared.netraLab;
  db.prepare("DELETE FROM runs WHERE expires<=?").run(Date.now());
  for (const [key,job] of jobs) if (job.expires<=Date.now()) jobs.delete(key);
  return shared.netraLab;
}

export function startLabRun(id: string, open: (signal: AbortSignal) => AsyncIterable<string>) {
  const { db, jobs } = state();
  if (jobs.has(id)) return { error: 409 };
  if (jobs.size >= 100 || [...jobs.values()].filter(job => job.status === 'running').length >= 3) return { error: 429 };
  const job: Run = { abort: new AbortController(), listeners: new Set(), status:'running', expires: Infinity };
  if (!db.prepare("INSERT OR IGNORE INTO runs VALUES (?, 'running', NULL, ?)").run(id,Date.now()+ttl).changes) return {error:409};
  jobs.set(id, job);
  const signal = AbortSignal.any([job.abort.signal,AbortSignal.timeout(90_000)]);
  const insert = db.prepare('INSERT INTO chunks VALUES (?, ?, ?)');
  const wake = () => job.listeners.forEach(listener => listener());
  const done = writeOpenUIRun({
    signal,
    source: (async function* () { yield* open(signal); })(),
    connected: () => job.listeners.size > 0,
    validate: text => !createNetraOpenUI().push(text,true).errors.length,
    writer: {
      async append(sequence,delta) { insert.run(id,sequence,delta); wake(); },
      async finish(status,validation) {
        job.status=status;
        job.expires=Date.now()+ttl;
        db.prepare('UPDATE runs SET status=?, validation=?, expires=? WHERE id=?').run(status,validation,job.expires,id);
        wake();
      },
    },
  });
  return { done };
}

export function stopLabRun(id: string) {
  state().jobs.get(id)?.abort.abort();
}

/** Each subscriber has one cursor. Only pull from SQLite on downstream demand. */
export function readLabRun(id: string, signal: AbortSignal, after = 0) {
  const { db,jobs } = state();
  const job = jobs.get(id);
  if (!job || signal.aborted) return new Response(null,{status:404});
  const next = db.prepare('SELECT delta FROM chunks WHERE id = ? AND seq = ?');
  const encoder = new TextEncoder();
  let wake: (()=>void) | undefined;
  const notify = () => { wake?.(); wake = undefined; };
  const detach = () => {
    job.listeners.delete(notify);
    signal.removeEventListener('abort',detach);
    notify();
  };
  job.listeners.add(notify);
  signal.addEventListener('abort',detach,{ once:true });
  return new Response(new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (job.listeners.has(notify)) {
        const row=next.get(id,after+1);
        if (row) {
          after++;
          controller.enqueue(encoder.encode(String(row.delta)));
          return;
        }
        if (job.status !== 'running') {
          detach();
          if (job.status==='failed' || job.status==='cancelled') controller.error(new Error('Generation stopped.'));
          else controller.close();
          return;
        }
        await new Promise<void>(resolve => { wake=resolve; });
      }
      if (signal.aborted) controller.close();
    },
    cancel: detach,
  }), {headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Netra-Run':id}});
}
