---
title: Errors
description: What fails, what the reader sees and what your code receives.
---
## HTTP errors from the route

| Status | Reason |
|---|---|
| 400 | The body is not JSON or the conversation is not valid |
| 413 | The request is too large |

On the client, any response that is not 2xx becomes an `ArtifactRequestError` with `code`, `status`, `serverCode`, `retryAfterSec`, `resetAt` and `retryable`. Status 408, 409, 425, 429 and 500 or higher count as retryable.

## Errors during an answer

The server sends `{ type: "error", message, recoverable }` and then `done`. Text and visuals that already arrived stay on screen. The failed message keeps `message.error`, and `retry()` sends it again.

| Case | What you get |
|---|---|
| The model returns nothing | "The model returned no text." |
| The model stalls | `ModelStalledError` with code `model_stalled` |
| The connection drops | `StreamInterruptedError` with code `stream_interrupted` and a `resumable` flag |
| No response for 90 seconds | An error with code `no_response` |
| A run takes too long or stops moving | `run.failed` with a plain message asking to try again |

## Broken model output

- A broken visual does not break the text around it.
- An unclosed block is closed at the end.
- `renderUi` returns an empty string for a spec it cannot draw.
- An OpenUI block with bad parameters is skipped and named in `errors`.

## Circuit breaker

Repeated HTML failures from one model open a circuit breaker so later answers take a safer path. The default breaker lives in memory. Pass your own `circuitBreaker` to share it between servers.
