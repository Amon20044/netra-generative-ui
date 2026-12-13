---
title: Validated React children
description: Map a model's data to a trusted component, pass named children and keep UI state across updates.
---
A custom React component runs in the host page. Register code you own. Give the model the component name, allowed inputs and slot names. Validate every value you pass through to a button, link, form or API call.

## Compose a card with a footer

```tsx
"use client";

import { createUiCatalog } from "netra-engine/ui";
import { NetraUi, type CustomUiComponentProps } from "netra-engine/ui/react";

const catalog = createUiCatalog([
  { name: "Parcel", args: ["code"], children: true },
]);

function Parcel({ code, children, slots }: CustomUiComponentProps) {
  return <article>
    <h3>Parcel {String(code)}</h3>
    {children}
    <footer>{slots?.footer}</footer>
  </article>;
}

const spec = {
  type: "Parcel", id: "parcel-7", code: "BOX-7",
  children: [
    { type: "Badge", text: "Packed", tone: "good" },
    { type: "Button", slot: "footer", label: "Track", ask: "Track BOX-7" },
  ],
};

export function Order({ send }: { send: (text: string) => void }) {
  return <NetraUi spec={spec} catalog={catalog} components={{ Parcel }}
    parseProps={{
      Parcel({ code }) {
        if (typeof code !== "string" || !/^BOX-[0-9]+$/.test(code)) {
          throw Error("Invalid parcel code");
        }
        return { code };
      },
    }}
    onAsk={send}
  />;
}
```

Only the returned props reach the component alongside Netra's reserved props. Throwing skips the invalid subtree. When no parser is registered, data props pass through. Avoid spreading them onto a DOM element.

| Input | Destination |
|---|---|
| Children without a slot | React children in source order |
| Child with `slot: "footer"` | An array at `slots.footer`, even for a single child |
| `id` | Component identity for a stable position in the tree |
| `onAsk` and `onAction` | Functions supplied by the host |
| `bindings` | Host operations, also available to nested HTML frames |
| `streaming` | True while the caller is streaming updates |

Slot names start with a letter and accept letters, digits, underscores and hyphens, up to 40 characters. A component chooses where to render each named group. An unused group stays hidden.

## Update just one part

Keep the same node ID and component type when patching an existing card. A changed ID can reset React state. Test by pinning a card in [the streaming demo](/ui#deltas). Then try a missing code and a second footer button. The missing code should hide only the invalid card. Both buttons should appear in order.

Use [React and streaming deltas](/docs/ui/react) for the update API and [HTML sandbox and API calls](/docs/ui/sandbox) for a named operation with input validation.
