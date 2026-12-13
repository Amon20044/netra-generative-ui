---
title: Streaming and resume
description: How an answer survives slow models, quiet periods and dropped connections.
---
Answers arrive as server sent events. `useArtifactStream` reads them for you. Read this page if you write your own client or run the server behind a proxy.

## Two protocols

| | Answer stream | Run stream |
|---|---|---|
| Made by | `createArtifactStreamResponse` | `createDrawingAgent` and `createRunRoute` |
| Events | Answer events such as `message_delta` and `artifact_delta` | Numbered run events |
| Resume | No | Yes, from any sequence number |
| Stop | Close the request | A `cancel` command |

## Answer events

`mode`, `plan`, `stage`, `template_define`, `message_start`, `message_delta`, `message_done`, `artifact_start`, `artifact_delta`, `artifact_snapshot`, `artifact_done`, `artifact_replace`, `artifact_remove`, `review`, `scene_build`, `usage`, `error` and `done`.

## Runs

A run keeps every event with a sequence number. A client that reconnects asks for events after the last one it saw.

```ts title="app/api/runs/route.ts"
import { createDrawingAgent, createRunRoute } from "netra-engine/agent";

export const agent = createDrawingAgent({ modules: "balanced" });

export const { GET, POST } = createRunRoute({
  agent,
  owner: (request) => sessionUserId(request),
});
```

`owner` comes from your own sign in. Only the owner can read or command a run. The default log lives in memory, so give `log` your own store if you run more than one server.

- Responses carry `x-netra-protocol: run` and `x-netra-run`.
- `GET` takes `id` and `after`, or the `Last-Event-ID` header.
- `POST` takes `{ id, command }` where the command is `cancel`, `approve` or `reject`.
- A run ends with `run.completed`, `run.failed` or `run.cancelled`.
- When the browser disconnects, the run is cancelled unless you set `detached`.

## Keep alive and watchdogs

| Guard | Default | Where |
|---|---|---|
| Keep alive comment | every 15s | Run stream |
| Stops a run with no progress | 150s | Run server |
| Stops a run that takes too long | 10 minutes | Run server |
| No first text from the model | 120s | `modelTimeouts.firstChunkMs` |
| Model goes quiet | 60s | `modelTimeouts.idleMs` |
| No bytes at all | 45s, doubled for answer streams | Client `idleTimeoutMs` |
| No progress | 200s | Client `stallTimeoutMs` |

Set a model timeout to `0` to turn it off.

## Resume on the client

Pass `runEndpoint` and the hook resumes a dropped run up to 3 times and removes repeated events.

```ts
const chat = useArtifactStream({ endpoint: "/api/chat", runEndpoint: "/api/runs" });
```

`quiet` turns true after 20 seconds without new output, so you can tell the reader the model is still working.

If you read a stream yourself, use `readArtifactStream` from `netra-engine/stream`.
