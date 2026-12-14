import type { GenerateText, GenerateTextStream, GenerateTextStreamOptions } from "../types/server.js";

type ModelText = string | AsyncIterable<unknown> | object;
type ChatGenerator = (options: GenerateTextStreamOptions) => ModelText | Promise<ModelText>;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const isStream = (v: unknown): v is AsyncIterable<unknown> => isObj(v) && typeof (v as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] === "function";
/** Text parts of a list of content parts (Anthropic blocks, Gemini parts, OpenAI Responses content); thoughts are not answer text. */
const partsText = (parts: unknown) => (Array.isArray(parts) ? parts.filter((x) => isObj(x) && x.thought !== true && (x.type === undefined || x.type === "text" || x.type === "output_text")).map((x) => str((x as Record<string, unknown>).text)).join("") : "");
const eventError = (e: Record<string, unknown>) => new Error(`The model stream reported an error: ${str(isObj(e.error) ? e.error.message : undefined) || str(e.message) || str(e.error) || str((e.response as Record<string, unknown> | undefined)?.status) || "no details"}`);

/**
 * The answer text in one streamed event. Each widely used streaming protocol marks its text deltas with a documented event, and
 * only those carry answer text:
 *   OpenAI Chat Completions   choices[0].delta.content
 *   OpenAI Responses          {type:"response.output_text.delta", delta}
 *   Anthropic Messages        {type:"content_block_delta", delta:{type:"text_delta", text}}
 *   Gemini                    candidates[0].content.parts[].text (parts marked thought are skipped)
 *   Vercel AI SDK fullStream  {type:"text-delta", text} (textDelta in v4)
 * Reasoning, tool calls, usage and lifecycle events carry no answer text and give "". An error event throws. An object of no known
 * protocol throws too, naming its keys, so a wrong adapter shows up at once instead of as an empty answer.
 */
export function textOfModelEvent(event: unknown): string {
  if (typeof event === "string") return event;
  if (!isObj(event)) throw new TypeError("The model adapter yielded a non-text chunk.");
  if (Array.isArray(event.choices)) return str((event.choices[0] as Record<string, unknown> | undefined)?.delta && ((event.choices[0] as Record<string, unknown>).delta as Record<string, unknown>).content);
  if (Array.isArray(event.candidates)) return partsText(((event.candidates[0] as Record<string, unknown> | undefined)?.content as Record<string, unknown> | undefined)?.parts);
  if (typeof event.type === "string") {
    const t = event.type, d = event.delta;
    if (t === "error" || t === "response.failed" || t === "response.error") throw eventError(event);
    if (t === "response.output_text.delta") return str(d);
    if (t === "content_block_delta") return isObj(d) && d.type === "text_delta" ? str(d.text) : "";
    if (t === "text-delta") return str(event.text) || str(event.textDelta) || str(d);
    return "";
  }
  throw new TypeError(`The model adapter yielded an object of no known stream protocol (keys: ${Object.keys(event).slice(0, 8).join(", ") || "none"}). Yield text, or the chunks of an OpenAI, Anthropic, Gemini or Vercel AI SDK stream.`);
}

/** The answer text of a completed (not streamed) response from the same providers, or of an object with a string "text". */
export function textOfModelResponse(response: unknown): string | null {
  if (!isObj(response)) return null;
  if (typeof response.text === "string") return response.text;
  if (typeof response.output_text === "string") return response.output_text;
  if (Array.isArray(response.choices)) return str(((response.choices[0] as Record<string, unknown> | undefined)?.message as Record<string, unknown> | undefined)?.content);
  if (Array.isArray(response.candidates)) return partsText(((response.candidates[0] as Record<string, unknown> | undefined)?.content as Record<string, unknown> | undefined)?.parts);
  if (Array.isArray(response.content)) return partsText(response.content);
  if (Array.isArray(response.output)) return response.output.map((o) => (isObj(o) && o.type === "message" ? partsText(o.content) : "")).join("");
  return null;
}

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
  const whole = typeof output === "string" ? output : isStream(output) ? null : textOfModelResponse(output);
  if (whole !== null) {
    if (!whole.trim()) throw new Error("The model returned no text.");
    yield whole;
    return;
  }
  if (!isStream(output)) {
    throw new TypeError("The model adapter must return text, a provider response, or a stream of text or provider events.");
  }
  let hasText = false;
  const first = timeouts.firstChunkMs ?? 120_000, idle = timeouts.idleMs ?? 60_000;
  const iterator = output[Symbol.asyncIterator]();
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
      const chunk = textOfModelEvent(step.value);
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
 * Adapt one chat callback to composition and optional one-shot decisions. Return the provider's stream or response as it is (OpenAI,
 * Anthropic, Gemini or the Vercel AI SDK), its text deltas, or plain text. System instructions, message roles, multimodal parts,
 * temperature and cancellation reach the host intact.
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
