---
title: Quick start
description: Connect a streaming model to a React app and test your first visual answer.
---
You need a React 18+ app, a server route and a model that streams text. This example uses Next.js and the OpenAI client with an OpenAI-compatible endpoint. To use a coding assistant, follow [Set up with a coding agent](/docs/agent).

## Install the packages

```install
netra-engine openai
```

Keep your key in the server environment. For DeepSeek V4.1 Flash through OpenCode Go, set these variables in your local environment file and restart the dev server.

```bash title=".env.local"
MODEL_BASE_URL=https://opencode.ai/zen/go/v1
MODEL_ID=deepseek-v4.1-flash
MODEL_API_KEY=your_provider_key
```

Use the matching endpoint, model ID and key for [a different provider](/docs/models). Never send the key to the browser.

## Add a server route

Netra calls your generator with the conversation and a system prompt. Yield each text fragment as it arrives.

```ts title="app/api/chat/route.ts"
import OpenAI from "openai";
import { createArtifactRoute } from "netra-engine/server";
import type { GenerateTextStream } from "netra-engine/types";

const client = new OpenAI({
  baseURL: process.env.MODEL_BASE_URL,
  apiKey: process.env.MODEL_API_KEY,
});

const generateTextStream: GenerateTextStream = async function* ({
  system, messages, temperature, abortSignal,
}) {
  const stream = await client.chat.completions.create(
    {
      model: process.env.MODEL_ID!,
      stream: true,
      temperature,
      messages: [
        ...(system ? [{ role: "system" as const, content: system }] : []),
        ...messages,
      ] as OpenAI.ChatCompletionMessageParam[],
    },
    { signal: abortSignal },
  );
  for await (const part of stream) yield part.choices[0]?.delta?.content ?? "";
};

export const POST = createArtifactRoute({ options: { generateTextStream } });
```

`createArtifactRoute` checks the request body, bounds its size, lets the browser pass only safe options and cancels the upstream model call when the browser disconnects.

## Render the chat

```tsx title="app/chat/page.tsx"
"use client";

import { ArtifactChat } from "netra-engine/client";

export default function ChatPage() {
  return (
    <ArtifactChat
      endpoint="/api/chat"
      cardProps={{ previewOptions: { autoResize: true } }}
    />
  );
}
```

Run your app and ask for something visual, such as "Compare three hosting plans side by side".

## Check the result

Open `/chat` and ask “Show a sortable table of January revenue of 1200 and February revenue of 1500.” You should see two rows and clickable column headers. If the request fails, check the endpoint and key on the server. If JSON appears as text, check the [streaming parser](/docs/parser).

Before you expose this route, require sign-in, limit requests and keep custom scripts disabled unless you need them. See [security](/docs/ui/security).

## Use your own components

Reuse components you already ship instead of asking the model to invent new ones. Register them in `createUiCatalog`, include `catalog.prompt({ deltas: true })` in your system prompt and pass `components` to `<NetraUi>`.

```tsx title="components/NetraAnswer.tsx"
"use client";

import { createUiCatalog, defineUiComponent } from "netra-engine/ui";
import { NetraUi, type CustomUiComponentProps } from "netra-engine/ui/react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const catalog = createUiCatalog([
  defineUiComponent({
    name: "MetricCard",
    description: "Shadcn metric card with title, value and status badge",
    args: ["title", "value", "status?"],
  }),
]);

function MetricCard({ title, value, status }: CustomUiComponentProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium">{String(title ?? "")}</CardTitle>
        {status ? <Badge variant="secondary">{String(status)}</Badge> : null}
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold tabular-nums">{String(value ?? "")}</div>
      </CardContent>
    </Card>
  );
}

export function NetraAnswer({ spec, onAsk }: { spec: unknown; onAsk?: (q: string) => void }) {
  return <NetraUi spec={spec} catalog={catalog} components={{ MetricCard }} onAsk={onAsk} />;
}
```

The model can now place `MetricCard` directly inside `Split`, `TopSplit`, `Bento` or `Grid` layouts and update individual cards in place with streaming deltas.

## Build your own chat shell

`useArtifactStream` gives you the state and `ArtifactMessage` draws one message when you want your own chat layout.

```tsx title="Chat.tsx"
"use client";

import { useState } from "react";
import { ArtifactMessage, useArtifactStream } from "netra-engine/client";

export function Chat() {
  const [input, setInput] = useState("");
  const { messages, artifacts, status, sendMessage, stop, error, retry } =
    useArtifactStream({ endpoint: "/api/chat" });
  const busy = status === "submitted" || status === "streaming";

  return (
    <div>
      {messages.map((message) => (
        <ArtifactMessage key={message.id} message={message} artifacts={artifacts} />
      ))}
      {error && <button onClick={() => retry()}>Try again</button>}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void sendMessage(input);
          setInput("");
        }}
      >
        <input value={input} onChange={(event) => setInput(event.target.value)} />
        {busy ? <button type="button" onClick={() => stop()}>Stop</button> : <button>Send</button>}
      </form>
    </div>
  );
}
```

## Build from the repository

To test local changes, run `npm ci` and `npm pack --workspace netra-engine` at the repo root. Install the resulting tarball in your app.

## Next

- [Use it in your app (shadcn/ui and streaming deltas)](/docs/ui/react)
- [Predefined spatial layouts](/docs/ui/layouts)
- [Models and keys](/docs/models)
- [Streaming and resume](/docs/streaming)
