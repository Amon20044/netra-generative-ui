# netra-engine

Generative UI for AI apps. Connect a model that streams text and get prose, charts, tables, flowcharts, forms and 3D scenes in your page.

[![npm](https://img.shields.io/npm/v/netra-engine?logo=npm&color=cb3837)](https://www.npmjs.com/package/netra-engine) [![license](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/Amon20044/netra-generative-ui/blob/main/LICENSE)

[Docs](https://netra.arisyn.studio/docs) · [Live demo](https://netra.arisyn.studio/demo) · [GitHub](https://github.com/Amon20044/netra-generative-ui)


<img src="https://raw.githubusercontent.com/Amon20044/netra-generative-ui/main/assets/scene-spending.png" alt="A spending dashboard drawn by netra-engine: stat cards with sparklines, a tabbed bar chart and a sortable table" width="860">

| | |
|---|---|
| <img src="https://raw.githubusercontent.com/Amon20044/netra-generative-ui/main/assets/scene-parcel.png" alt="A flowchart with an icon on every step, views and a loop back" width="420"> | <img src="https://raw.githubusercontent.com/Amon20044/netra-generative-ui/main/assets/car-costs.png" alt="A car cost calculator with sliders and a live chart" width="420"> |
| Flowcharts with icons, branches and loops | Live calculators that recompute as you drag |
| <img src="https://raw.githubusercontent.com/Amon20044/netra-generative-ui/main/assets/trip.png" alt="A three day trip plan" width="420"> | <img src="https://raw.githubusercontent.com/Amon20044/netra-generative-ui/main/assets/scene-lesson.png" alt="A lesson with steps and a diagram" width="420"> |
| Plans and timelines | Step by step lessons |

Every image is the real renderer drawing sample data.

## Quick start

```bash
npm install netra-engine
```

Server, in any handler that uses the Web `Request` and `Response` types:

```ts
// app/api/chat/route.ts
import { createArtifactRoute } from "netra-engine/server";
import { streamText, type ModelMessage } from "ai";
import { model } from "@/lib/model"; // any client that streams text works

export const POST = createArtifactRoute({
  options: {
    generateTextStream: ({ system, messages, temperature, abortSignal }) =>
      streamText({ model, system, messages: messages as ModelMessage[], temperature, abortSignal }).textStream,
  },
});
```

Client:

```tsx
"use client";
import { ArtifactChat } from "netra-engine/client";

export default function Page() {
  return <ArtifactChat endpoint="/api/chat" cardProps={{ previewOptions: { autoResize: true } }} />;
}
```

For your own layout, use `useArtifactStream` with `ArtifactMessage`. React 18 or later and Node 18.18 or later.

## AI Agent-Driven Setup

Hand Claude Code, Codex or Cursor the public skill so it inspects your components and wires Netra automatically:

```bash
mkdir -p .claude/skills/netra-engine && curl -fsSL https://netra.arisyn.studio/agent/SKILL.md -o .claude/skills/netra-engine/SKILL.md
```

Then ask your agent to wire `/api/chat` and register your existing shadcn/ui components with `createUiCatalog` and `<NetraUi>`.

## Reuse-first UI, custom React components and streaming deltas

1. **Reuse first.** Register your own React or shadcn/ui components with `defineUiComponent` and `createUiCatalog`, alongside built-in primitives (`Stat`, `Chart`, `Table`, `Flowchart`, `Form`, `Steps`, `Tabs`, `Alert`).
2. **Predefined spatial layouts second.** Arrange reusable components in `Split`, `TopSplit`, `Bento`, `Dashboard`, `Report`, `Compare`, `Detail` or `Guide` regions without asking the model to write CSS. Empty slots are skipped automatically.
3. **Custom UI last.** Fall back to sandboxed `Html` only when no reusable component and layout fits.

```tsx
import { createUiCatalog, defineUiComponent } from "netra-engine/ui";
import { NetraUi, useUiDeltaStream } from "netra-engine/ui/react";

const catalog = createUiCatalog([
  defineUiComponent({ name: "ServiceCard", args: ["name", "status", "latency"] }),
]);

const { tree, apply } = useUiDeltaStream(initialSpec, catalog);
// Stream tiny tuple updates without remounting React state:
// apply(["patch", "svc-api", { status: "healthy", latency: "32ms" }]);

<NetraUi spec={tree} catalog={catalog} components={{ ServiceCard }} onAsk={(text) => sendMessage(text)} />;
```


## Exports

| Path | Contents |
|---|---|
| `netra-engine` | Core without React |
| `netra-engine/server` | Routes, streaming, prompts, review |
| `netra-engine/client` | `useArtifactStream`, `ArtifactChat`, artifact views |
| `netra-engine/ui`, `/ui/react` | Component catalogue, `renderUi`, `mountUi`, `NetraUi` |
| `netra-engine/openui`, `/openui/react`, `/openui/queue` | OpenUI Lang lessons and stored runs |
| `netra-engine/agent` | Runs with resume, approval and cancel |
| `netra-engine/stream`, `/types` | Protocol readers and types |
| `netra-engine/iframe`, `/sanitizer` | Sandboxed frame and HTML sanitizer |
| `netra-engine/icons`, `/styles`, `/classifier` | Icons, style presets, answer mode |
| `netra-engine/three`, `/geometry`, `/studio`, `/tools`, `/math` | 3D scenes, meshes, export and agent tools |

The package has no runtime dependencies. React, `@openuidev/lang-core`, `zod` and `three` are optional peers. The `netra-mcp` command runs the scene tools as an MCP server.

## 3D scenes that stream

`netra-engine/three` builds a scene from a compact spec, and the parts appear as the model writes them. A checker then looks for floating parts, hidden labels and parts poking through walls, and asks the model to fix what it finds.

<img src="https://raw.githubusercontent.com/Amon20044/netra-generative-ui/main/assets/scene3d-streaming.png" alt="A windmill scene drawn at three points as its parts arrive: first the ground and tower, then the door, windows and cap, then the whole scene with its sails" width="860">

A sample scene, written by hand, drawn at three points as its parts arrive.

## Benchmarks

Measured by the benchmarks in the [repository](https://github.com/Amon20044/netra-generative-ui#benchmarks), with `deepseek-v4.1-flash`. Times and 3D tokens are medians.

**[Leaderboard](https://github.com/Amon20044/netra-generative-ui/blob/main/benchmarks/leaderboard/LEADERBOARD.md)**, 0 to 100, every area weighted the same, built from the runs below:

| | 2D | 3D | Combined |
|---|---:|---:|---:|
| Netra (component prompt for 2D, parts format for 3D) | **82.6** | 75.6 | **79.1** |
| OpenUI Lang | 82.1 | no 3D | not ranked |
| json-render (shadcn) | 73.0 | no 3D | not ranked |
| Raw code, no engine (plain HTML, three.js page) | 68.0 | **75.8** | 71.9 |
| Netra chat pipeline (2D) | 55.2 | 75.6 | 65.4 |

Netra's 2D lead is half a point and came after a streaming fix found on the same prompts. Only 4 of its 8 head-to-head answers passed the strict check, against 6 for OpenUI Lang and 7 for json-render. The three.js page edges Netra on 3D.

**3D, [Netra PartStream](https://github.com/Amon20044/netra-generative-ui/tree/main/benchmarks/partstream)** (20 holdout prompts, against the same model writing a three.js page):

| | three.js page | Netra |
|---|---:|---:|
| First part on screen | 21.4 s | **4.2 s** |
| Whole scene | 21.4 s | **12.3 s** |
| Prompt tokens | **172** | 25,604 |
| Checklist score (one non-blind grader) | **83.9%** | 77.6% |

**2D, [OpenUI's official benchmark](https://github.com/Amon20044/netra-generative-ui/tree/main/benchmarks/openui-official)** (7 scenarios):

| | OpenUI Lang | Netra |
|---|---:|---:|
| Tokens for OpenUI's own samples, all 7 (tiktoken) | 4,800 | **3,040** |
| Live: valid answers | 7/7 | 7/7 |
| Live: output tokens, all 7 | 3,546 | **2,436** |
| Live: median total time | 7.4 s | **4.3 s** |

The losses are reported too: the three.js pages scored higher on the 3D checklist, Netra sends far more prompt tokens for 3D, and on Netra's own 2D prompts its component answers failed the strict check more often than OpenUI Lang's or json-render's. Method and limits for each are linked above.

## Safety

Model output is untrusted. Predefined UI is built from data with every value escaped. Custom code and generated documents run in sandboxed iframes without same origin access. Scripts in generated documents are off unless you set `allowScripts`. Keep provider keys on the server, and add sign in and rate limits to your routes. Details: [security](https://netra.arisyn.studio/docs/ui/security).

## More

- [Netra UI reference](docs/ui.md)
- [OpenUI adapter](docs/OPENUI.md)
- [3D scene reference](docs/three.md)
- [Architecture](docs/ARCHITECTURE.md) and [decision graph](docs/DECISION-GRAPH.md)
- [Review loop](docs/REVIEW.md)
- [Benchmarks and method](docs/BENCHMARKS.md)
- [Integration prompt](docs/INTEGRATION_PROMPT.md) and the skills in `agent-instructions/skills`
- [Changelog](CHANGELOG.md)

## Credits and license

MIT. Lucide icons (ISC), Three.js (MIT) and KaTeX (MIT). The `text2three` skill is original work inspired by the staged approach of [img2threejs](https://github.com/img2threejs/img2threejs) (Apache-2.0).
