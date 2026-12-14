---
name: netra-engine
description: Add netra-engine generative UI to an app. A server route streams a model's answer, and a chat surface draws the charts, tables, flowcharts, forms and 3D scenes in it as they arrive. Your own components can be registered for the model to use. Use when wiring Netra into a project, connecting a model provider, registering components, or finding out why an answer drew wrong or not at all.
---

# netra-engine

The model writes a normal answer with small JSON blocks in it. Netra parses them while they stream, checks them against a catalogue of components, and draws them in a sandboxed frame. You own two ends: a server route and a chat surface. Everything in between is built in.

This skill needs only the `netra-engine` package installed in the project (`npm install netra-engine`). It requires React 18 or later and Node 18.18 or later. The package's own guides are in `node_modules/netra-engine/docs/`.

## 1. Connect the model

Netra never calls a model on its own. Give it one function. It may return text, a text stream, or your provider's stream or response unchanged:

```ts
import { createModelAdapter } from "netra-engine/server";

const model = createModelAdapter(({ system, messages, temperature, abortSignal }) =>
  client.chat.completions.create(
    { model: MODEL_ID, stream: true, temperature, messages: [{ role: "system", content: system }, ...messages] },
    { signal: abortSignal },
  ),
);
```

These are read with no mapping on your side:

- OpenAI Chat Completions and Responses
- Anthropic Messages
- Gemini (`@google/genai`)
- the Vercel AI SDK (`textStream`, `fullStream` or a `generateText` result)

Only answer text is kept. Reasoning, tool calls and usage events are skipped, and an error event stops the answer with the provider's message.

Keep the project's current provider and model. Keep keys on the server.

## 2. The server route

Any handler that takes a Web `Request` and returns a `Response`:

```ts
// app/api/chat/route.ts
import { createArtifactRoute } from "netra-engine/server";

export const POST = createArtifactRoute({
  options: { ...model, allowScripts: true, followUps: true },
});
```

`allowScripts` turns on narration, live charts, formulas and 3D. They still run only inside the sandboxed frame. Add `search` to research before answering: `wikipediaSearch()`, or any function that returns `{ title, url, snippet }[]`.

## 3. The chat surface

```tsx
"use client";
import { ArtifactChat } from "netra-engine/client";

export default function Page() {
  return <ArtifactChat endpoint="/api/chat" />;
}
```

For your own layout, use `useArtifactStream` with `ArtifactMessage` from the same entry.

## 4. Use the project's own components first

Look at what the project already has before adding anything. Register its components so the model reaches for them first:

```tsx
import { createUiCatalog, defineUiComponent } from "netra-engine/ui";
import { NetraUi } from "netra-engine/ui/react";

const catalog = createUiCatalog([defineUiComponent({ name: "ServiceCard", args: ["name", "status", "latency"] })]);
<NetraUi spec={spec} catalog={catalog} components={{ ServiceCard }} onAsk={(text) => send(text)} />;
```

Then, in this order:

1. The project's registered components and the built-in ones (`Stat`, `Chart`, `Table`, `Flowchart`, `Form`, `Steps`, `Tabs` and the rest).
2. The built-in layouts that arrange them without CSS: `Split`, `TopSplit`, `Bento`, `Dashboard`, `Report`, `Compare`, `Detail`, `Guide`. Empty slots are dropped.
3. Sandboxed custom HTML, only when nothing above fits.

Map the host's design tokens once with `theme`. Do not restyle per answer.

## 5. 3D scenes

3D turns on by itself when a request is about an object, mechanism, organism or place. To write or edit a scene spec yourself, use the `text2three` skill if it is installed. If it is not, print the guide the engine gives models from the installed version:

```sh
node -e 'import("netra-engine/server").then((m) => console.log(m.buildScene3dRule()))'
```

## Rules

- Model output is untrusted. Draw it only through Netra's components or `HtmlArtifactCard` from `netra-engine/iframe`.
- Never add `allow-same-origin` to the frame. Never `eval` model output.
- Keep provider keys on the server. Add sign-in and rate limits to the route before it goes public.
- Do not position Netra overlays with `position: fixed`.

## When something looks wrong

1. **Nothing drew where a visual was expected.** Check that `allowScripts` is on for narration, charts, formulas and 3D. A block that names an unknown component, or holds JSON that cannot be read, is dropped on purpose. The stream's stage events say what was dropped and why.
2. **A 3D scene is blank.** Open the console inside the frame. WebGPU falls back to WebGL by itself. Check that the three.js CDN is reachable and that the page's CSP allows it.
3. **Something is clipped.** The layout guard repaired it. Elements it changed carry a `data-nx-fixed` attribute.
4. **The model ignored the format.** Check that the route's system prompt reached the model: the adapter must pass `system` through.
5. **The answer stopped.** A `ModelStalledError` means no text arrived for 120 s before the first chunk, or 60 s between chunks. A `TypeError` naming keys means the adapter returned an object of no known provider format.

## Before handing back

In the running app, check each of these:

- one plain text answer
- one answer with a chart or table
- one 3D request
- cancelling an answer mid-stream
- a phone-width window
