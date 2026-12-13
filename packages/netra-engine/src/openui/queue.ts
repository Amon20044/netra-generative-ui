import { createNetraOpenUI } from "./index.js";
import { writeOpenUIRun } from "./run.js";

/** Minimal D1-compatible database contract. Use primary reads for the connection lease. */
export interface OpenUIDatabase {
  prepare(sql:string): {
    bind(...params: (string|number)[]): {
      run(): Promise<{meta:{changes:number}}>;
      first<T>(): Promise<T|null>;
      all<T>(): Promise<{results:T[]}>;
    };
  };
}

export const OPENUI_RUN_SCHEMA = `
CREATE TABLE IF NOT EXISTS netra_openui_runs (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, status TEXT NOT NULL,
  reader_until INTEGER NOT NULL, created INTEGER NOT NULL, validation TEXT
);
CREATE TABLE IF NOT EXISTS netra_openui_chunks (
  run TEXT NOT NULL REFERENCES netra_openui_runs(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL, delta TEXT NOT NULL, PRIMARY KEY(run,seq)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS netra_runs_age ON netra_openui_runs(created);
`;

/** Give the queue only server-issued job IDs. Obtain owner from an authenticated session.
 * The host queues a message after create(), renews presence while the reader is connected
 * and calls consume() from a queue worker, never from the client stream's pull callback.
 */
export function openUIQueue(db: OpenUIDatabase, now=Date.now,
  validate:(text:string)=>boolean = text=>!createNetraOpenUI().push(text,true).errors.length) {
  const sql=(text:string,...values:(string|number)[])=>db.prepare(text).bind(...values);
  return {
    async create(id:string, owner:string) {
      if (!id || !owner) throw new Error("Missing run identity");
      const result=await sql("INSERT INTO netra_openui_runs(id,owner,status,reader_until,created) VALUES(?,?,'queued',0,?) ON CONFLICT(id) DO NOTHING",id,owner,now()).run();
      return result.meta.changes===1;
    },
    async presence(id:string, owner:string, connected:boolean) {
      await sql("UPDATE netra_openui_runs SET reader_until=? WHERE id=? AND owner=? AND status IN ('queued','running')",connected ? now()+15000 : 0,id,owner).run();
    },
    async read(id:string,owner:string,after=0) {
      if (!Number.isSafeInteger(after) || after<0) throw new RangeError("Invalid sequence");
      const run=await sql("SELECT status,validation FROM netra_openui_runs WHERE id=? AND owner=?",id,owner)
        .first<{status:string; validation:string|null}>();
      if (!run) return null;
      const {results}=await sql("SELECT seq,delta FROM netra_openui_chunks WHERE run=? AND seq>? ORDER BY seq LIMIT 33",id,after)
        .all<{seq:number;delta:string}>();
      return {...run,chunks:results.slice(0,32),more:results.length>32};
    },
    async consume(id:string, open:()=>AsyncIterable<string>, signal?:AbortSignal) {
      const claim=await sql("UPDATE netra_openui_runs SET status='running' WHERE id=? AND status='queued'",id).run();
      if (claim.meta.changes!==1) return null;
      return writeOpenUIRun({
        source:(async function*(){signal?.throwIfAborted(); yield* open();})(), signal, now,
        connected:async () => {
          const row=await sql("SELECT reader_until FROM netra_openui_runs WHERE id=?",id).first<{reader_until:number}>();
          return !!row && row.reader_until>now();
        },
        validate,
        writer:{
          async append(seq,delta) {
            await sql("INSERT INTO netra_openui_chunks(run,seq,delta) VALUES (?,?,?)",id,seq,delta).run();
          },
          async finish(status,validation) {
            await sql("UPDATE netra_openui_runs SET status=?, validation=? WHERE id=? AND status='running'",status,validation,id).run();
          },
        },
      });
    },
  };
}
