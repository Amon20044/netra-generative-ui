import test from "node:test";
import assert from "node:assert/strict";
import { createModelAdapter, textOfModelEvent, textOfModelResponse } from "../dist/server/index.js";

// A host hands its provider's stream over as it is. Each protocol below is a sequence of the events its SDK yields, with reasoning,
// tool, usage and lifecycle events mixed in: only the answer text may come out.
const read = async (events) => {
  const { generateTextStream } = createModelAdapter(async function* () { for (const e of events) yield e; });
  let text = "";
  for await (const chunk of generateTextStream({ system: "s", messages: [{ role: "user", content: "hi" }] })) text += chunk;
  return text;
};

test("OpenAI Chat Completions chunks: content deltas only, reasoning and the usage chunk ignored", async () => {
  assert.equal(await read([
    { object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", content: "" } }] },
    { object: "chat.completion.chunk", choices: [{ index: 0, delta: { reasoning_content: "let me think" } }] },
    { object: "chat.completion.chunk", choices: [{ index: 0, delta: { content: "Hello" } }] },
    { object: "chat.completion.chunk", choices: [{ index: 0, delta: { content: " world" } }] },
    { object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
    { object: "chat.completion.chunk", choices: [], usage: { prompt_tokens: 3, completion_tokens: 2 } },
  ]), "Hello world");
});

test("OpenAI Responses events: output_text deltas only", async () => {
  assert.equal(await read([
    { type: "response.created", response: {} },
    { type: "response.reasoning_summary_text.delta", delta: "hmm" },
    { type: "response.output_text.delta", delta: "Hi" },
    { type: "response.function_call_arguments.delta", delta: "{\"a\":" },
    { type: "response.output_text.delta", delta: "!" },
    { type: "response.completed", response: {} },
  ]), "Hi!");
});

test("Anthropic Messages events: text_delta only, thinking and tool input ignored", async () => {
  assert.equal(await read([
    { type: "message_start", message: { id: "m" } },
    { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "plan" } },
    { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "sig" } },
    { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Bonjour" } },
    { type: "ping" },
    { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: "{" } },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 4 } },
    { type: "message_stop" },
  ]), "Bonjour");
});

test("Gemini chunks: text parts only, thought parts skipped", async () => {
  assert.equal(await read([
    { candidates: [{ content: { role: "model", parts: [{ text: "planning", thought: true }] } }] },
    { candidates: [{ content: { role: "model", parts: [{ text: "Hola" }] } }] },
    { candidates: [{ content: { role: "model", parts: [{ text: " mundo" }] }, finishReason: "STOP" }], usageMetadata: { totalTokenCount: 9 } },
  ]), "Hola mundo");
});

test("Vercel AI SDK fullStream parts: text-delta only (v5 text, v4 textDelta)", async () => {
  assert.equal(await read([
    { type: "start" }, { type: "start-step" }, { type: "reasoning-delta", id: "r", text: "think" },
    { type: "text-start", id: "t" }, { type: "text-delta", id: "t", text: "Ciao" }, { type: "tool-call", toolName: "x", input: {} },
    { type: "text-delta", textDelta: " a tutti" }, { type: "text-end", id: "t" }, { type: "finish-step" }, { type: "finish" },
  ]), "Ciao a tutti");
});

test("plain text deltas still work, mixed with nothing else", async () => {
  assert.equal(await read(["one ", "two"]), "one two");
});

test("an error event stops the answer with the provider's message", async () => {
  await assert.rejects(read([{ type: "content_block_delta", delta: { type: "text_delta", text: "Hi" } }, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }]), /Overloaded/);
  await assert.rejects(read([{ type: "text-delta", text: "Hi" }, { type: "error", error: "connection reset" }]), /connection reset/);
  await assert.rejects(read([{ type: "response.failed", response: { status: "failed" } }]), /error/);
});

test("an object of no known protocol is named, not turned into an empty answer", async () => {
  await assert.rejects(read([{ token: "Hi" }]), (e) => e instanceof TypeError && /no known stream protocol \(keys: token\)/.test(e.message));
  assert.throws(() => textOfModelEvent(42), /non-text chunk/);
});

test("a stream of only lifecycle events is an empty answer, reported as such", async () => {
  await assert.rejects(read([{ type: "message_start" }, { type: "message_stop" }]), /returned no text/);
});

test("completed responses: OpenAI, Responses, Anthropic, Gemini and Vercel generateText", async () => {
  const whole = async (response) => { const a = createModelAdapter(async () => response); return a.generateText({ prompt: "p" }); };
  assert.equal(await whole({ choices: [{ message: { role: "assistant", content: "Done" } }] }), "Done");
  assert.equal(await whole({ output: [{ type: "reasoning", summary: [] }, { type: "message", content: [{ type: "output_text", text: "OK" }] }] }), "OK");
  assert.equal(await whole({ output_text: "Short", output: [] }), "Short");
  assert.equal(await whole({ content: [{ type: "thinking", thinking: "..." }, { type: "text", text: "Fine" }] }), "Fine");
  assert.equal(await whole({ candidates: [{ content: { parts: [{ text: "x", thought: true }, { text: "Bien" }] } }] }), "Bien");
  assert.equal(await whole({ text: "From generateText" }), "From generateText");
  assert.equal(textOfModelResponse({ nothing: true }), null);
  await assert.rejects(whole({ nothing: true }), /must return text, a provider response, or a stream/);
});
