---
title: API overview
description: Every export path and what it is for.
---
| Import | What it gives you |
|---|---|
| `netra-engine` | Core, without React |
| [`netra-engine/server`](/docs/api/server) | Routes, streaming, prompts, review |
| [`netra-engine/client`](/docs/api/client) | React hook, chat and artifact views |
| [`netra-engine/parser`](/docs/parser) | Stream framing, validation and recovery |
| `netra-engine/types` | Types only |
| [`netra-engine/stream`](/docs/api/stream) | Parsers and readers for the protocol |
| [`netra-engine/agent`](/docs/api/agent) | Runs, tools, resume and cancel |
| [`netra-engine/ui`](/docs/api/ui) | Netra UI renderer and catalogue |
| `netra-engine/ui/react` | `NetraUi`, `NetraUiStyles` |
| [`netra-engine/openui`](/docs/api/openui) | OpenUI Lang catalogue and reader |
| `netra-engine/openui/react` | `LessonView`, `LessonBlock` |
| `netra-engine/openui/queue` | Stored runs |
| [`netra-engine/iframe`](/docs/api/other) | Sandboxed artifact frame and card |
| [`netra-engine/sanitizer`](/docs/api/other) | HTML sanitizer |
| [`netra-engine/classifier`](/docs/api/other) | Picks an answer mode |
| [`netra-engine/styles`](/docs/api/other) | Style presets and design CSS |
| [`netra-engine/icons`](/docs/api/other) | Icon registry |
| [`netra-engine/three`](/docs/api/other) | 3D scene spec and engine helpers |
| [`netra-engine/geometry`](/docs/api/other) | Meshes and file export |
| [`netra-engine/tools`](/docs/api/other) | Scene tools for agents |
| [`netra-engine/studio`](/docs/api/other) | `createStudio` |
| [`netra-engine/math`](/docs/api/other) | Safe expressions, motion and noise helpers |

The package has no runtime dependencies. React, `@openuidev/lang-core`, `zod` and `three` are optional peers, needed only by the parts that use them.
