import { event } from "../stream/events.js";
import type { Emit } from "./lifecycle.js";

/**
 * The orchestration trail. Every answer is a chain of agents handing work on: the director reads the intent, research gathers sources, the
 * composer writes, the builder assembles 3D live, the reviewer checks, the repairer fixes. Each announces itself (start, done, with the step it
 * took over from and how long it took) as a `stage` event, so a client can show who is working right now, several at once if they overlap.
 */
export class AgentTrail {
  private started = new Map<string, number>();
  private last: string | undefined;
  constructor(private readonly emit: Emit) {}

  start(id: string, label: string, role: string): void {
    if (this.started.has(id)) return;
    this.started.set(id, Date.now());
    this.emit(event.stage(id, label, "start", undefined, undefined, { role, ...(this.last ? { from: this.last } : {}) }));
  }

  done(id: string, label: string, role: string, detail?: string, status: "done" | "error" = "done"): void {
    const t0 = this.started.get(id);
    if (t0 === undefined) return;
    this.started.delete(id);
    this.emit(event.stage(id, label, status, detail, undefined, { role, ms: Date.now() - t0 }));
    this.last = id;
  }

  /** Run a step as an agent. Errors are reported on the trail and re-thrown to the caller. */
  async run<T>(id: string, label: string, role: string, fn: () => Promise<T>, detail?: (v: T) => string | undefined): Promise<T> {
    this.start(id, label, role);
    try {
      const v = await fn();
      this.done(id, label, role, detail?.(v));
      return v;
    } catch (e) {
      this.done(id, label, role, e instanceof Error ? e.message.slice(0, 120) : "failed", "error");
      throw e;
    }
  }
}
