---
title: Use it in your app
description: Render built-in specs, plug in your own shadcn/ui React components and stream live incremental deltas.
---
## React (`<NetraUi>`)

```tsx
import { NetraUi } from "netra-engine/ui/react";

export function Answer({ spec }: { spec: unknown }) {
  return <NetraUi spec={spec} onAsk={(text) => console.log(text)} />;
}
```

| Prop | Type | What it does |
|---|---|---|
| `spec` | `unknown` | A component tree, a spatial layout (`Split`, `TopSplit`, `Bento`, `Dashboard`), a compact tuple or a mix with `Html` nodes |
| `catalog` | `UiCatalog` | Optional custom component catalogue from `createUiCatalog(...)` |
| `components` | `UiComponentMap` | Map of your own React components (shadcn/ui, BoardUI, Tailwind, etc.) |
| `parseProps` | Parser map | [Validate props and render named child slots](/docs/ui/children) |
| `bindings` | `UiBindings` | [Named operations for custom frames](/docs/ui/sandbox) |
| `deltas` | `readonly UiDelta[]` | Optional incremental deltas applied on top of `spec` |
| `streaming` | `boolean` | Forwarded to custom React components while a stream is active |
| `theme` | `ArtifactTheme` | Optional. Without it the kit follows your page theme |
| `onAction` | `(action) => void` | Every action a component raises |
| `onAsk` | `(text) => void` | Follow-up text from buttons, forms and custom components |
| `className`, `style` | | Applied to the wrapper |
| `nonce` | `string` | Your CSP nonce |

Render `NetraUiStyles` once in your layout so the first server-rendered paint is styled immediately.

```tsx
import { NetraUiStyles } from "netra-engine/ui/react";

<NetraUiStyles />
```

## Plug in shadcn/ui or any React component

Register your existing React components once with `defineUiComponent` and `createUiCatalog`. Each component adds a single compact signature line to your prompt, keeping token cost tiny while letting the model reuse your real UI inside any predefined layout (`Split`, `TopSplit`, `Bento`, `Grid`, `Card`, `Tabs`).

```tsx title="lib/ui-catalog.tsx"
import { createUiCatalog, defineUiComponent } from "netra-engine/ui";
import type { CustomUiComponentProps } from "netra-engine/ui/react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export const appCatalog = createUiCatalog([
  defineUiComponent({
    name: "ServiceStatus",
    description: "Live service card with status badge, p95 latency and inspect button",
    args: ["name", "status", "latency", "region?"],
    aliases: ["ServiceCard"],
  }),
]);

export function ServiceStatus({ name, status, latency, region, onAsk }: CustomUiComponentProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{String(name ?? "")}</CardTitle>
        <Badge variant={status === "degraded" ? "destructive" : "secondary"}>
          {String(status ?? "healthy")}
        </Badge>
      </CardHeader>
      <CardContent className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">
          {String(region ?? "global")} · p95 {String(latency ?? "")}
        </span>
        <Button size="sm" variant="outline" onClick={() => onAsk?.(`Inspect logs for ${name}`)}>
          Inspect
        </Button>
      </CardContent>
    </Card>
  );
}

// Include this compact block in your model's system prompt:
export const catalogSystemPrompt = appCatalog.prompt({ deltas: true });
```

Then pass `catalog` and `components` to `<NetraUi>`:

```tsx
<NetraUi
  spec={tree}
  catalog={appCatalog}
  components={{ ServiceStatus }}
  onAsk={sendMessage}
/>
```

## Pre-built streaming deltas (`useUiDeltaStream`)

Instead of asking the model to re-emit an entire screen when one card changes, stream tiny NDJSON tuple deltas. Custom React components keep their local React state (`useState`, focus, open drawers) because updates patch nodes by `id` in place.

| Tuple op | Meaning |
|---|---|
| `["replace", tree]` | Set or replace the whole UI tree |
| `["add", parentId, node, index?]` | Insert a child into a container (`null` or `""` targets root) |
| `["patch", id, { prop: value }]` | Update props on one node without remounting |
| `["append", id, prop, value]` | Append an item to an array prop (like table `rows`) or string prop |
| `["remove", id]` | Remove a node by `id` |
| `["done"]` | Mark the delta stream complete |

```tsx title="components/LiveDeltaPanel.tsx"
"use client";

import { NetraUi, useUiDeltaStream } from "netra-engine/ui/react";
import { appCatalog, ServiceStatus } from "@/lib/ui-catalog";

export function LiveDeltaPanel() {
  const { tree, streaming, apply, push, finish } = useUiDeltaStream(
    {
      type: "TopSplit",
      id: "root",
      ratio: "60/40",
      left: { type: "ServiceStatus", id: "svc-api", name: "Billing API", status: "degraded", latency: "284ms", region: "eu-west-1" },
      right: { type: "Alert", id: "note", tone: "warn", text: "Investigating elevated p95." },
    },
    appCatalog,
  );

  const mitigate = () => {
    apply(["patch", "svc-api", { status: "healthy", latency: "36ms" }]);
    apply(["patch", "note", { tone: "good", text: "Latency recovered to 36ms." }]);
    finish();
  };

  return (
    <div className="space-y-3">
      <button type="button" onClick={mitigate}>Apply recovery deltas</button>
      <NetraUi spec={tree} streaming={streaming} catalog={appCatalog} components={{ ServiceStatus }} />
    </div>
  );
}
```

When streaming NDJSON text directly from a server response, call `push(chunkText)` on each chunk as it arrives.

## Without a framework

```ts
import { mountUi } from "netra-engine/ui";

const ui = mountUi(document.getElementById("answer")!, spec, {
  onAsk: (text) => chat.send(text),
});

ui.update(nextSpec);
ui.destroy();
```

`ensureUiKit(document, { nonce })` injects styles and the interactive runtime once. `mountUi` calls it for you.

## As an HTML string

`renderUi` returns HTML and never throws.

```ts
import { renderUi } from "netra-engine/ui";

const html = renderUi(spec, { mode: "inline" });
```

Use `mode: "inline"` when inserting the output straight into your own page. It isolates any `Html` node inside a self-sizing sandboxed iframe that matches your active color scheme.

> [!WARNING]
> Never insert `frame` mode output directly into your own page. It expects an outer sandboxed artifact frame.
