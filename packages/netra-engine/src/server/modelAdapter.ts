import type { GenerateText, GenerateTextStream, GenerateTextStreamOptions } from "../types/server.js";

type ModelText = string | AsyncIterable<string>;
type ChatGenerator = (options: GenerateTextStreamOptions) => ModelText | Promise<ModelText>;

/** Normalize a completed response or a stream at the SDK boundary. Never stringify provider events. */
/** The model stopped sending text: no first chunk within `firstChunkMs`, or a gap longer than `idleMs` mid-answer. */
export class ModelStalledError extends Error {
  readonly code = "model_stalled";
  constructor(readonly seconds: number, readonly started: boolean) {
    super(started ? `The model stopped writing (nothing new for ${seconds} seconds). Try again, or pick a faster model.` : `The model did not start answering within ${seconds} seconds. Try again, or pick a faster model.`);
    this.name = "ModelStalledError";
  }
}

export interface ModelTimeouts {
  /** Time allowed before the first text chunk (thinking models need longer). Default 120 s. 0 disables. */
  firstChunkMs?: number;
  /** Longest allowed gap between chunks once text is flowing. Default 60 s. 0 disables. */
  idleMs?: number;
}

const STALL = Symbol("stall");

export async function* modelTextChunks(result: ModelText | Promise<ModelText>, signal?: AbortSignal, timeouts: ModelTimeouts = {}): AsyncGenerator<string> {
  const output = await result;
  signal?.throwIfAborted();
  if (typeof output === "string") {
    if (!output.trim()) throw new Error("The model returned no text.");
    yield output;
    return;
  }
  if (!output || typeof output[Symbol.asyncIterator] !== "function") {
    throw new TypeError("The model adapter must return text or an async iterable of text chunks.");
  }
  let hasText = false;
  const first = timeouts.firstChunkMs ?? 120_000, idle = timeouts.idleMs ?? 60_000;
  const iterator = (output as AsyncIterable<unknown>)[Symbol.asyncIterator]();
  try {
    for (;;) {
      const limit: number = hasText ? idle : first;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const step: IteratorResult<unknown> | typeof STALL = limit > 0
        ? await Promise.race([iterator.next(), new Promise<typeof STALL>((resolve) => { timer = setTimeout(() => resolve(STALL), limit); })]).finally(() => clearTimeout(timer))
        : await iterator.next();
      if (step === STALL) throw new ModelStalledError(Math.round(limit / 1000), hasText);
      if (step.done) break;
      signal?.throwIfAborted();
      const chunk: unknown = step.value;
      if (typeof chunk !== "string") throw new TypeError("The model adapter yielded a non-text chunk.");
      if (chunk.length) {
        hasText ||= Boolean(chunk.trim());
        yield chunk;
      }
    }
  } catch (error) {
    // Release the provider's stream (closes the HTTP request) before reporting.
    void Promise.resolve(iterator.return?.()).catch(() => undefined);
    throw error;
  }
  signal?.throwIfAborted();
  if (!hasText) throw new Error("The model returned no text.");
}

/**
 * Adapt one chat callback to composition and optional one-shot decisions. Return
 * the provider's completed text or its text delta stream. System instructions,
 * message roles, multimodal parts, temperature and cancellation reach the host intact.
 */
export function createModelAdapter(generate: ChatGenerator): { generateTextStream: GenerateTextStream; generateText: GenerateText } {
  const generateTextStream = (args: GenerateTextStreamOptions) => {
    args.abortSignal?.throwIfAborted();
    return modelTextChunks(generate(args), args.abortSignal);
  };
  return {
    generateTextStream,
    async generateText({ prompt, ...options }) {
      let text = "";
      for await (const chunk of generateTextStream({ ...options, messages: [{ role: "user", content: prompt }] })) text += chunk;
      return text;
    },
  };
}
