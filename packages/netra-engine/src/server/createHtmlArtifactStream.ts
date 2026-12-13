import {
  ArtifactLifecycle,
  MessageLifecycle,
  type Emit,
} from "../core/lifecycle.js";
import { StreamingEnvelopeParser } from "../artifacts/artifactEnvelope.js";
import { parseArtifactEnvelope } from "../artifacts/artifactEnvelope.js";
import { ArtifactBuffer } from "../stream/buffering.js";
import { sanitizeHtml } from "../sanitizer/sanitizeHtml.js";
import type { ResolvedServerConfig } from "../types/server.js";

function composeSystem(...parts: (string | undefined)[]): string {
  return parts.filter(Boolean).join("\n\n");
}

/** Floor and ceiling for the adaptive snapshot cadence, in milliseconds. */
const AUTO_SNAPSHOT_MIN_MS = 250;
const AUTO_SNAPSHOT_MAX_MS = 1500;
/**
 * Each snapshot carries the whole sanitized document, so wire cost is quadratic
 * too. One millisecond per 20 characters caps snapshot traffic near 20KB/s.
 * Snapshots are only the client's last-valid fallback (the card paints from the
 * raw deltas), so a coarse cadence costs nothing visible.
 */
const AUTO_SNAPSHOT_CHARS_PER_MS = 20;

/**
 * Cadence that scales with document size: 250ms while the page is small, 1s at
 * 20KB, capped at 1.5s. The first snapshot is immediate, a trailing snapshot
 * always follows, and `artifact_done` is exact.
 */
export function autoSnapshotInterval(htmlLength: number): number {
  return Math.min(
    AUTO_SNAPSHOT_MAX_MS,
    Math.max(AUTO_SNAPSHOT_MIN_MS, Math.floor(htmlLength / AUTO_SNAPSHOT_CHARS_PER_MS)),
  );
}

export interface HtmlArtifactStreamResult {
  messageId: string;
  artifactId: string | null;
  finalHtml: string;
}

export interface HtmlArtifactTextStreamOptions {
  /** Raw model text chunks, already prompted to emit the Netra envelope. */
  textStream: AsyncIterable<string>;
  /** Sanitizer config used for snapshots and final HTML. */
  sanitize: ResolvedServerConfig["sanitize"];
  /** Whether this artifact should render as seamless/camouflaged UI. */
  camouflage?: boolean;
  /**
   * Snapshot cadence in milliseconds. `0` snapshots every renderable delta.
   * `"auto"` scales with document size (see {@link autoSnapshotInterval}).
   */
  snapshotIntervalMs?: number | "auto";
}

/**
 * Generate an HTML artifact. Streams a short assistant message, then the
 * artifact: `artifact_start`, buffered `artifact_delta`s, periodic sanitized
 * `artifact_snapshot`s, and finally a sanitized `artifact_done` derived from an
 * authoritative full-text parse.
 */
export async function streamHtmlArtifact(
  config: ResolvedServerConfig,
  emit: Emit,
): Promise<HtmlArtifactStreamResult> {
  const textStream = await config.generateTextStream({
    system: composeSystem(config.system, config.htmlSystemPrompt),
    messages: config.messages,
    temperature: config.temperature,
    abortSignal: config.abortSignal,
  });

  return streamHtmlArtifactFromTextStream(
    {
      textStream,
      sanitize: config.sanitize,
      camouflage: config.presentation === "seamless",
      snapshotIntervalMs: config.snapshotIntervalMs,
    },
    emit,
  );
}

/**
 * Provider-agnostic artifact streamer. Use this when a framework such as
 * LangChain gives you an `AsyncIterable<string>`. The caller is responsible
 * for prompting the model with
 * `HTML_ARTIFACT_SYSTEM_PROMPT` (or equivalent) before passing chunks here.
 */
export async function streamHtmlArtifactFromTextStream(
  options: HtmlArtifactTextStreamOptions,
  emit: Emit,
): Promise<HtmlArtifactStreamResult> {
  const message = new MessageLifecycle(emit);
  const artifact = new ArtifactLifecycle(emit, undefined, {
    camouflage: options.camouflage,
  });
  const parser = new StreamingEnvelopeParser();
  const buffer = new ArtifactBuffer();
  const snapshotIntervalMs = options.snapshotIntervalMs ?? 0;
  const intervalFor = () =>
    snapshotIntervalMs === "auto"
      ? autoSnapshotInterval(buffer.raw.length)
      : snapshotIntervalMs;

  message.start();

  let rawText = "";
  let artifactStarted = false;
  let lastSnapshotAt = 0;

  // A skipped snapshot is replaced by one trailing snapshot so a pause in the
  // model output never leaves the preview stale.
  let trailing: ReturnType<typeof setTimeout> | null = null;
  const clearTrailing = () => {
    if (trailing) clearTimeout(trailing);
    trailing = null;
  };
  const maybeSnapshot = (force = false) => {
    const now = Date.now();
    const wait = lastSnapshotAt + intervalFor() - now;
    if (!force && wait > 0) {
      trailing ??= setTimeout(() => {
        trailing = null;
        maybeSnapshot(true);
      }, wait);
      return;
    }
    clearTrailing();
    const candidate = buffer.commit();
    if (!candidate) return;
    lastSnapshotAt = now;
    const { html } = sanitizeHtml(candidate, options.sanitize);
    artifact.snapshot(html);
  };

  try {
    for await (const chunk of options.textStream) {
      rawText += chunk;
      for (const ev of parser.feed(chunk)) {
        if (ev.kind === "message") {
          message.delta(ev.delta);
        } else if (ev.kind === "artifact_open") {
          // The short message ends as soon as the artifact begins.
          message.done();
          artifact.start(ev.title);
          artifactStarted = true;
        } else {
          buffer.append(ev.delta);
          artifact.delta(ev.delta);
          maybeSnapshot();
        }
      }
    }

  } finally {
    clearTrailing();
  }

  // Drain any buffered tail.
  for (const ev of parser.flush()) {
    if (ev.kind === "message") message.delta(ev.delta);
    else if (ev.kind === "artifact_open") {
      message.done();
      artifact.start(ev.title);
      artifactStarted = true;
    } else {
      buffer.append(ev.delta);
      artifact.delta(ev.delta);
    }
  }

  // Authoritative final parse over the entire model output.
  const parsed = parseArtifactEnvelope(rawText);

  const finalSource = parsed.hasArtifact ? parsed.html : buffer.raw;
  if (!artifactStarted && !finalSource.trim()) {
    message.done(parsed.assistantMessage || rawText.trim() || "I couldn't generate an artifact for that request.");
    return {
      messageId: message.id,
      artifactId: null,
      finalHtml: "",
    };
  }

  if (!artifactStarted) {
    // The streaming split never opened an artifact; recover from the final parse.
    message.done(parsed.assistantMessage || undefined);
    artifact.start(parsed.title);
  } else {
    message.done();
  }

  const { html: finalHtml } = sanitizeHtml(finalSource, options.sanitize);
  artifact.done(finalHtml);

  return {
    messageId: message.id,
    artifactId: artifact.id,
    finalHtml,
  };
}
