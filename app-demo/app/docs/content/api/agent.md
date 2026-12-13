---
title: netra-engine/agent
description: Runs that can be watched, resumed, approved and cancelled.
---
```ts
import { createDrawingAgent, createRunRoute } from "netra-engine/agent";
```

## createDrawingAgent

| Option | Default |
|---|---|
| `modules` | a preset `full`, `balanced`, `fast` or `off`, or your own settings |
| `tools` | tools the model may call |
| `log` | `MemoryEventLog` |
| `narration` | progress messages |
| `detached` | keep running after the browser leaves |
| `approvalTimeoutMs` | `120000` |
| `keepAliveMs` | `15000` |

`agent.respond(options, begin)` answers a request as a run. `agent.begin`, `agent.replay` and `agent.command` give you the parts.

## createRunRoute

`createRunRoute({ agent, owner })` returns `{ GET, POST }`. See [streaming and resume](/docs/streaming#runs).

## Run events

Each event has `event_id`, `run_id`, `seq`, `timestamp`, `type`, `channel`, `source` and `payload`. The channels are `narration`, `execution`, `artifacts` and `control`. `RUN_EVENT_TYPES` lists every type.

## All exports

<!-- exports:agent -->
