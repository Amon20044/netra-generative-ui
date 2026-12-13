---
title: netra-engine/stream
description: Read and write the protocol yourself.
---
| Export | What it does |
|---|---|
| `readArtifactStream(response, signal, options)` | Iterate the events of an answer, with resume and timeouts |
| `SseDecoder`, `RunSseDecoder` | Decode server sent events |
| `encodeSseEvent`, `encodeRunEvent` | Encode them |
| `PredictiveHtmlParser`, `StreamingHtmlProjector` | Turn partial HTML into something safe to show |
| `ArtifactBuffer` | Collect artifact text |
| `isArtifactStreamEvent`, `isRunEvent`, `isTerminalRunEvent` | Type guards |

`readArtifactStream` takes `onRunEvent`, `resume(afterSeq)`, `idleTimeoutMs` and `stallTimeoutMs`.

## All exports

<!-- exports:stream -->
