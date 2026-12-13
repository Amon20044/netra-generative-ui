// Minimal typings for the one `cloudflare:workers` surface we use. The full
// @cloudflare/workers-types package conflicts with the DOM lib the app needs.
declare module 'cloudflare:workers' {
  interface DurableObjectStorageLike {
    get<T = unknown>(key: string): Promise<T | undefined>;
    put(key: string, value: unknown): Promise<void>;
    put(entries: Record<string, unknown>): Promise<void>;
    deleteAll(): Promise<void>;
    setAlarm(scheduledTime: number): Promise<void>;
  }
  export class DurableObject<Env = unknown> {
    protected ctx: { storage: DurableObjectStorageLike };
    protected env: Env;
    constructor(ctx: unknown, env: Env);
  }
  export const env: Record<string, unknown>;
}
