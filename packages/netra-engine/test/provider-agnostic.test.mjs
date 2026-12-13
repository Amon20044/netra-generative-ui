import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createArtifactStreamResponse,
  CircuitBreaker,
  MemoryCircuitStore,
  streamHtmlArtifactFromTextStream,
} from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";

const sanitize = {
  allowForms: true,
  allowScripts: false,
  allowInlineStyles: true,
  allowStyleTags: true,
  allowSvg: true,
  allowExternalFonts: false,
};

async function* chunks(parts) {
  for (const part of parts) yield part;
}

async function requestMode(generateTextStream, options = {}) {
  const response = createArtifactStreamResponse({
    mode: "artifact",
    messages: [{ role: "user", content: "Draw a chart." }],
    generateTextStream,
    ...options,
  });
  const events = [];
  for await (const event of readArtifactStream(response)) events.push(event);
  return events.find((event) => event.type === "mode")?.mode;
}

test("failures on one adapter cannot disable visuals on another adapter", async () => {
  let healthy = false;
  const flaky = () => {
    if (!healthy) throw new Error("provider unavailable");
    return chunks(["Now available"]);
  };
  for (let i = 0; i < 3; i++) assert.equal(await requestMode(flaky), "artifact");
  healthy = true;
  assert.equal(await requestMode(flaky), "markdown", "the failing adapter retains its own cooldown");
  assert.equal(await requestMode(() => chunks(["Other backend"])), "artifact");
});

test("hosts can share a circuit across request-bound adapter functions; cancellation does not open it", async () => {
  const circuitBreaker = new CircuitBreaker({ failureThreshold: 1, store: new MemoryCircuitStore() });
  const controller = new AbortController();
  await requestMode(() => {
    controller.abort();
    throw new Error("caller stopped");
  }, { circuitBreaker, abortSignal: controller.signal });
  assert.equal(circuitBreaker.status(), "closed");
  await requestMode(() => { throw new Error("backend unavailable"); }, { circuitBreaker });
  assert.equal(circuitBreaker.status(), "open");
  assert.equal(await requestMode(() => chunks(["Fallback"]), { circuitBreaker }), "markdown");
});

test("provider-agnostic text stream emits artifact lifecycle", async () => {
  const events = [];
  const result = await streamHtmlArtifactFromTextStream(
    {
      sanitize,
      snapshotIntervalMs: 0,
      textStream: chunks([
        "<assistant_message>Here</assistant_message>",
        '<html_artifact title="Signup">',
        "<!DOCTYPE html><html><body><form>",
        '<label for="email">Email</label><input id="email" type="email">',
        "</form></body></html></html_artifact>",
      ]),
    },
    (event) => events.push(event),
  );

  assert.ok(result.messageId.startsWith("msg_"));
  assert.ok(result.artifactId.startsWith("art_"));
  assert.match(result.finalHtml, /<form>[\s\S]*Email[\s\S]*<\/form>/);
  assert.equal(events.some((event) => event.type === "artifact_start"), true);
  assert.equal(events.some((event) => event.type === "artifact_delta"), true);
  assert.equal(events.some((event) => event.type === "artifact_snapshot"), true);
  assert.equal(events.at(-1).type, "artifact_done");
});

test("provider-agnostic text stream marks camouflage artifacts", async () => {
  const events = [];
  await streamHtmlArtifactFromTextStream(
    {
      sanitize,
      camouflage: true,
      snapshotIntervalMs: 0,
      textStream: chunks([
        "<assistant_message>Inline</assistant_message>",
        '<html_artifact title="Inline UI">',
        "<!DOCTYPE html><html><body><main>Camouflage</main></body></html>",
        "</html_artifact>",
      ]),
    },
    (event) => events.push(event),
  );

  const start = events.find((event) => event.type === "artifact_start");
  assert.equal(start.camouflage, true);
});

test("provider-agnostic text stream recovers bare HTML", async () => {
  const events = [];
  const result = await streamHtmlArtifactFromTextStream(
    {
      sanitize,
      snapshotIntervalMs: 0,
      textStream: chunks([
        "```html\n<!DOCTYPE html><html><body><main><h1>Hello",
        "</h1></main></body></html>\n```",
      ]),
    },
    (event) => events.push(event),
  );

  assert.match(result.finalHtml, /<h1>Hello<\/h1>/);
  assert.equal(events.some((event) => event.type === "artifact_start"), true);
});

test("provider-agnostic text stream does not emit empty artifacts for plain text", async () => {
  const events = [];
  const result = await streamHtmlArtifactFromTextStream(
    {
      sanitize,
      snapshotIntervalMs: 0,
      textStream: chunks([
        "I can help test camouflage, but I need an actual UI shape to render.",
      ]),
    },
    (event) => events.push(event),
  );

  assert.ok(result.messageId.startsWith("msg_"));
  assert.equal(result.artifactId, null);
  assert.equal(result.finalHtml, "");
  assert.equal(events.some((event) => event.type === "artifact_start"), false);
  assert.equal(events.some((event) => event.type === "artifact_done"), false);
  assert.equal(events.at(-1).type, "message_done");
});
