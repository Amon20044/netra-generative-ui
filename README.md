<div align="center">

# Netra

**Generative UI for AI apps.** Your model streams text. Your users get charts, tables, flowcharts, forms and 3D scenes, drawn as the answer arrives.

[![npm](https://img.shields.io/npm/v/netra-engine?logo=npm&color=cb3837)](https://www.npmjs.com/package/netra-engine)
[![CI](https://github.com/Amon20044/netra-generative-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/Amon20044/netra-generative-ui/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[Live demo](https://netra.arisyn.studio/demo) · [Docs](https://netra.arisyn.studio/docs) · [npm](https://www.npmjs.com/package/netra-engine) · [Benchmarks](#benchmarks)

<img src="assets/scene-spending.png" alt="A spending dashboard drawn by netra-engine: three stat cards with sparklines, a tabbed bar chart and a sortable table" width="860">

</div>

## What it does

A model writes a small JSON spec inside its normal answer. Netra parses it while it streams, checks it against a catalogue of components, and draws it in your page. The model never writes CSS or layout code, so answers stay consistent with your design and cost fewer tokens.

```html
<netra-ui title="Q3 at a glance" use="ui">
{"type":"Dashboard","kpis":[["Revenue","$48.2k",0.12,[31,35,40,48]],["Churn","2.1%",-0.3]],
 "chart":{"kind":"area","labels":["Jul","Aug","Sep"],"series":[{"name":"Revenue","values":[40,44,48]}]}}
</netra-ui>
```

When nothing in the catalogue fits, the model can still write its own HTML or SVG. That runs in a sandboxed frame with no access to your page.

## Install

```bash
npm install netra-engine
```

Server route (any handler that uses the Web `Request` and `Response` types):

```ts
// app/api/chat/route.ts
import { createArtifactRoute } from "netra-engine/server";
import { streamText, type ModelMessage } from "ai";
import { model } from "@/lib/model"; // any client that streams text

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
  return <ArtifactChat endpoint="/api/chat" />;
}
```

Just want the renderer? Draw a spec you already have:

```tsx
import { NetraUi } from "netra-engine/ui/react";

<NetraUi spec={{ type: "Chart", kind: "line", labels: ["Jan", "Feb", "Mar"], series: [{ name: "Users", values: [120, 180, 260] }] }} />
```

React 18 or later, Node 18.18 or later. Works with any model that streams text: the [Vercel AI SDK](https://ai-sdk.dev), OpenAI, Anthropic, DeepSeek, local models.

## What you can draw

| | |
|---|---|
| <img src="assets/scene-parcel.png" alt="A flowchart of a parcel's journey with icons on every step, views for Standard, Same day and Pickup point, and a loop back for a missed delivery" width="420"> | <img src="assets/trip.png" alt="A three day trip plan" width="420"> |
| **Flowcharts** with icons, branches, loops and views. Laid out for you, editable in place. | **Plans and timelines** with days, steps and places. |
| <img src="assets/car-costs.png" alt="A car cost calculator with sliders and a chart that updates as you drag" width="420"> | <img src="assets/scene-lesson.png" alt="A lesson with steps and a diagram" width="420"> |
| **Live calculators.** Sliders and formulas recompute in the page with no custom code. | **Lessons** that walk through an idea one step at a time. |

The catalogue has 78 components and 7 layouts: `Stat`, `Chart` (bar, line, area, pie, donut, scatter), `Table` (sort, search, pages), `Flowchart`, `Form`, `Tabs`, `Steps`, `Timeline`, `Calendar`, `Terminal`, `FileTree` and more. The layouts (`Dashboard`, `Report`, `Compare`, `Detail`, `Guide`, `TopSplit`, `Bento`) arrange them without the model writing layout code. Register your own React or shadcn/ui components with `defineUiComponent` and the model uses them like the built-ins.

All images above are the real renderer drawing sample data. See [docs/ui.md](docs/ui.md) for every component.

## 3D scenes and the editor

`netra-engine/three` turns a compact scene spec into an interactive Three.js view: parts, joints, motion paths, booleans and labels. `netra-engine/studio` is the editor your users can open on any scene to move, rotate and scale parts, edit paths and export.

## Entry points

| Import | What it gives you |
|---|---|
| `netra-engine/server` | `createArtifactRoute`, streaming, prompts, review |
| `netra-engine/client` | `ArtifactChat`, `useArtifactStream`, message and artifact views |
| `netra-engine/ui`, `netra-engine/ui/react` | the component catalogue, `renderUi`, `mountUi`, `NetraUi` |
| `netra-engine/parser` | the streaming parser on its own (no React, no DOM) |
| `netra-engine/agent` | resumable runs with approval and cancel |
| `netra-engine/three`, `/studio`, `/geometry` | 3D scenes, the editor, meshes and export |
| `netra-engine/iframe`, `/sanitizer` | the sandboxed frame and HTML sanitizer |

## Benchmarks

### OpenUI's official benchmark

We ran [OpenUI's own token benchmark](https://github.com/thesysdev/openui/tree/main/benchmarks) as published and added a Netra column. It has seven scenarios: a table, a chart, a contact form, a dashboard, a pricing page, a settings panel and a product page. Tokens are counted with tiktoken `gpt-5`, the same counter OpenUI uses.

| | YAML | Vercel JSON-Render | Thesys C1 JSON | OpenUI Lang | **Netra** |
|---|---:|---:|---:|---:|---:|
| Tokens, all seven of OpenUI's samples | 9,129 | 10,180 | 9,650 | 4,800 | **3,040** |

Netra needs 36.7% fewer tokens than OpenUI Lang and 70.1% fewer than Vercel JSON-Render. Every Netra file was also validated and rendered: 7/7 valid, 7/7 rendered, and 100% of the visible content (396/396) and behaviour (69/69) of OpenUI's versions came through.

We then sent OpenUI's seven prompts to DeepSeek V4.1 Flash, once with OpenUI's official system prompt and once with Netra's component prompt.

| Live, DeepSeek V4.1 Flash | Valid | Asked-for items | Output tokens | Median total time |
|---|---|---|---:|---:|
| OpenUI Lang (official prompt) | 7/7 | 44/44 | 3,546 | 7.4 s |
| **Netra (component prompt)** | **7/7** | **44/44** | **2,436** | **4.3 s** |

Method, the converter's carried and dropped props, the first live pass (6/7 valid before we fixed our prompt hints and checker) and limits: [benchmarks/openui-official](benchmarks/openui-official/README.md).

### Head to head on Netra's own prompts

We ran the same 8 prompts through Netra, json-render (shadcn), OpenUI Lang and plain HTML on **DeepSeek V4.1 Flash**, one call each, with each framework's own system prompt. Netra's automatic thinking picked Instant for every prompt, so all 32 calls ran without reasoning.

| Format | Valid output | Rendered | First token | First drawable UI | Total | Output tokens |
|---|---|---|---|---|---|---|
| **Netra** | **8/8** | 7/8 | 2.5 s | 8.7 s | 18.3 s | 1,664 |
| json-render (shadcn) | 7/8 | 8/8 | 2.2 s | 2.9 s | 17.4 s | 1,812 |
| OpenUI Lang | 6/8 | 8/8 | 2.1 s | 2.1 s | 8.1 s | 632 |
| Plain HTML | n/a | 8/8 | 1.6 s | 13.6 s | 27.5 s | 3,266 |

Medians over 8 prompts. Netra was the only format with every answer valid. It was slower to show its first piece of UI, and OpenUI Lang wrote the shortest answers. One run on one machine, so read it as a snapshot, not a ranking. Full method, per-prompt ranges, package sizes and limits: [benchmarks/headtohead/runs/2026-12-13-flash](benchmarks/headtohead/runs/2026-12-13-flash/README.md).

<img src="benchmarks/headtohead/runs/2026-12-13-flash/charts/validity.svg" alt="Valid outputs per format" width="420"> <img src="benchmarks/headtohead/runs/2026-12-13-flash/charts/first-renderable.svg" alt="Time to first drawable UI per format" width="420">

## Repository layout

```
packages/netra-engine   the library (published to npm as netra-engine)
examples/local-demo/    a local component playground using sample data
docs/                   the guide, the same pages as netra.arisyn.studio/docs
benchmarks/headtohead   the comparison harness, prompts and results
benchmarks/openui-official  OpenUI's official benchmark with a Netra column
assets/                 images used in this README
```

## Develop

```bash
git clone https://github.com/Amon20044/netra-generative-ui.git
cd netra-generative-ui
npm install
npm run demo      # open http://127.0.0.1:4173
npm test          # typecheck, build and the full test suite for the library
```

Hand your coding agent the skill and it can wire Netra into your app for you:

```bash
mkdir -p .claude/skills/netra-engine && curl -fsSL https://netra.arisyn.studio/agent/SKILL.md -o .claude/skills/netra-engine/SKILL.md
```

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Report security problems privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
