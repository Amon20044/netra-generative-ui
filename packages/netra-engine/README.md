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
