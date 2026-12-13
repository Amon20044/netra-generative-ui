/** A storage adapter should enforce a unique (run,sequence) key and reject writes after finish.
 * The worker must claim the job before opening its model stream. A reader never starts a model.
 */
export type OpenUIStatus = "complete" | "invalid" | "failed" | "cancelled";
export interface OpenUIWriter {
  append(sequence: number, delta: string): Promise<void>;
  finish(status: OpenUIStatus, validation: "client" | "server" | "none"): Promise<void>;
}

export interface OpenUIRunOptions {
  source: AsyncIterable<string>;
  writer: OpenUIWriter;
  connected: () => boolean | Promise<boolean>;
  validate: (source: string) => boolean;
  signal?: AbortSignal;
  now?: () => number;
}

/** Single consumer. Await durable writes before pulling more tokens. Never retry a generation.
 * This persists untrusted text. Always parse and validate it again before rendering on a new device.
 */
export async function writeOpenUIRun({source, writer, connected, validate, signal, now=Date.now}: OpenUIRunOptions) {
  let sequence=0, last=now(), pending="", full="";
  const flush = async () => {
    if (!pending) return;
    await writer.append(++sequence,pending);
    pending="";
    last=now();
  };
  let status: OpenUIStatus = "failed";
  let validation: "client" | "server" | "none" = "none";
  try {
    for await (const delta of source) {
      signal?.throwIfAborted();
      if (full.length + delta.length > 32_768) throw new RangeError("OpenUI output exceeds limit");
      full += delta;
      pending += delta;
      // Flush the first complete statement promptly. Don't split a UTF-16 surrogate pair.
      if (!/[\uD800-\uDBFF]$/.test(pending) &&
          ((!sequence && pending.includes("\n")) || pending.length >= 512 || now()-last >= 120)) await flush();
    }
    signal?.throwIfAborted();
    await flush();
    if (full.trim()) {
      validation = await connected() ? "client" : "server";
      status = validation === "client" || validate(full) ? "complete" : "invalid";
    }
  } catch {
    status = signal?.aborted ? "cancelled" : "failed";
  }
  await writer.finish(status,validation);
  return {sequence,status,validation};
}
