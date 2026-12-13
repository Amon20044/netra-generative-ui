---
title: HTML sandbox and API calls
description: Give an interactive widget one named operation, validate its input and keep credentials in your app.
---
Try [the seat calculator](/ui#component=Html). Change the number of seats to 3 and select **Get price**. The frame asks the host for a quote. The host returns $36 a month. Change the number to 26 to see the rejection path.

Use a built-in [Form](/docs/ui/forms) for a calculation that only needs arithmetic. Use a custom frame when the interaction needs its own markup or JavaScript.

## Give the frame one operation

This example works with the repository build of [Netra UI](/docs/quickstart#build-from-the-repository). Keep the binding object stable so a re-render doesn't cancel a pending call.

```tsx
"use client";

import { defineUiBinding } from "netra-engine/ui";
import { NetraUi } from "netra-engine/ui/react";

const bindings = {
  quote: defineUiBinding((input) => {
    if (typeof input !== "number" || !Number.isInteger(input)
      || input < 1 || input > 25) throw Error("Invalid quantity");
    return input;
  }, (seats) => ({ total: 12 * seats })),
};

const widget = {
  type: "Html",
  title: "Team price",
  html: '<label>Seats <input type="number" value="3"></label><button>Get price</button><output aria-live="polite"></output>',
  css: 'button,input{padding:8px;margin:4px}output{display:block}',
  js: `document.querySelector("button").onclick = async () => {
    const out = document.querySelector("output");
    try {
      const seats = document.querySelector("input").valueAsNumber;
      const price = await netra.call("quote", seats);
      out.textContent = "$" + price.total + " per month";
    } catch {
      out.textContent = "Enter a whole number from 1 to 25.";
    }
  }`,
};

export function Price() {
  return <NetraUi spec={widget} bindings={bindings} />;
}
```

In plain JavaScript, use `mountUi(element, widget, { bindings })` and call `destroy()` on unmount. In an OpenUI lesson, pass the same bindings to `LessonView`. The optional fourth argument of `Custom(title, html, css, js)` runs inside the frame.

## Connect your own API

Replace the second argument of `defineUiBinding` with a function like this. Your server must check the signed-in account, quantity, permissions and rate limits again. Return only public display data to the frame.

```ts
async function quote(seats: number, signal: AbortSignal) {
  const response = await fetch("/api/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seats }),
    signal,
  });
  if (!response.ok) throw Error("Quote unavailable");
  const { total } = await response.json();
  if (!Number.isFinite(total)) throw Error("Invalid response");
  return { total };
}
```

## Set boundaries

Every custom frame in the same renderer can request its bindings. Mount separate renderers when permissions differ. Keep writes, purchases and destructive actions behind a trusted confirmation outside the frame. A model can call a binding without a click.

| Limit | Behavior |
|---|---|
| Input | Up to 8,192 JSON characters |
| Output | Up to 65,536 JSON characters |
| Pending requests | Four per mounted renderer |
| Time | The host aborts after 10 seconds. Pass the signal to fetch. |
| Errors | Callers get a short rejection. Handle it inside the widget. |

The inline frame allows scripts and has an opaque origin. Its content policy blocks direct fetches, external scripts, form submissions and nested frames. A response uses a private message port. Treat frame code as untrusted even with these restrictions. Never put secrets or personal records in its source or responses.

`renderUi(spec)` alone produces HTML intended for a separate sandbox. Never inject its default output directly into a page. For inline rendering use `NetraUi` or `mountUi`. See [security](/docs/ui/security), [MDN on sandbox flags](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe#sandbox) and [message channels](https://developer.mozilla.org/en-US/docs/Web/API/MessageChannel).
