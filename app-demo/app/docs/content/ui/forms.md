---
title: Forms, buttons and events
description: Let a component ask a follow-up question or send your app an event.
---
## Buttons

`ask` sends a follow-up message. `href` opens an `http` or `https` link. Variants are `primary`, `secondary`, `outline` and `ghost`.

```ui
{
  "type": "Row",
  "children": [
    { "type": "Button", "label": "Explain the trade-offs", "ask": "Explain the trade-offs" },
    { "type": "Button", "label": "Read the source", "href": "https://github.com/Amon20044/netra-generative-ui", "variant": "secondary" }
  ]
}
```

## Forms

A form collects a few values and then asks a question with them. `{name}` in `submit.ask` is replaced by the field value.

```ui
{
  "type": "Form",
  "title": "Size a server",
  "fields": [
    { "name": "users", "label": "Daily users", "kind": "number", "value": 500 },
    { "name": "region", "label": "Region", "kind": "select", "options": ["Europe", "Asia", "Americas"] },
    { "name": "burst", "label": "Traffic has sharp peaks", "kind": "switch" }
  ],
  "submit": { "label": "Recommend a setup", "ask": "Recommend a server for {users} users in {region}" }
}
```

| Kind | Draws | Notes |
|---|---|---|
| `text`, `number`, `email`, `password`, `time` | An input | `prefix` and `suffix` add a unit, such as `$` or `kg` |
| `textarea` | A multi-line input | |
| `select` | A dropdown | `options` as strings or `{ label, value }` |
| `radio` | Choice cards | Each option can carry a `hint` |
| `slider` | A range with its value shown | `min`, `max`, `step` or `options: [min, max, step]` |
| `switch`, `checkbox` | An on/off control | Counts as 1 or 0 in a formula |
| `date` | A date picker | |
| `otp` | A one-time code box | `length` from 4 to 8 digits |

A form has at most 12 fields.

## Live calculators

Add `results` and the form recomputes as the reader types or drags. No model call and no script from the model: each result is a formula over the field names. The first values are computed on the server, so the answer is right before any script runs.

```ui
{
  "type": "Form",
  "title": "Mortgage",
  "fields": [
    { "name": "price", "label": "Home price", "kind": "slider", "min": 100000, "max": 1500000, "step": 10000, "value": 600000, "format": "currency" },
    { "name": "down", "label": "Down payment", "kind": "slider", "min": 0, "max": 50, "value": 20, "suffix": "%" },
    { "name": "rate", "label": "Interest rate", "kind": "slider", "min": 2, "max": 10, "step": 0.1, "value": 6.5, "suffix": "%" },
    { "name": "years", "label": "Term", "kind": "radio", "options": [{ "label": "15 years", "value": 15 }, { "label": "30 years", "value": 30 }], "value": 30 }
  ],
  "results": [
    { "label": "Monthly payment", "expr": "pmt(rate/100/12, years*12, price*(1-down/100))", "format": "currency" },
    { "label": "Total interest", "expr": "pmt(rate/100/12, years*12, price*(1-down/100))*years*12 - price*(1-down/100)", "format": "currency" }
  ],
  "chart": { "label": "Paid over time", "expr": "pmt(rate/100/12, years*12, price*(1-down/100))*12*t", "x": "t", "from": 0, "to": "years" }
}
```

- **Formulas** use `+ - * / % ^`, the comparisons `< > <= >= == !=`, and these functions: `min`, `max`, `round`, `floor`, `ceil`, `abs`, `sqrt`, `pow`, `exp`, `ln`, `log`, `clamp`, `if(test, a, b)`, `pmt(rate, periods, amount)` and `fv(rate, periods, amount, deposit)`. Percent literals such as `6.5%` work. Nothing else can be reached, so a formula cannot touch the page.
- **Choices** feed formulas through their `value`. Give each option a number: `{ "label": "Pro", "value": 24 }`.
- **A result can use an earlier result** when you give it a `name`.
- **`format`** is `currency`, `percent`, `number` or `compact` (`12.4k`).
- **`chart`** plots `expr` as `x` runs from `from` to `to`. Both ends can be formulas, such as `"to": "years"`.
- **Submit** sends the field values and the current results with the follow-up question.

`nxkCalc(expr, vars)` and `nxkFormat(value, format)` are exported from `netra-engine/ui` if you want the same maths in your app.

## Single controls

`Slider`, `Input`, `Textarea`, `Select`, `RadioGroup`, `Switch`, `Checkbox`, `InputOTP` and `DatePicker` also work on their own, outside a form. They render flat, with no card around them, so a settings list or a sign-in step reads as one surface.

```ui
["Stack",
  ["Switch", "Email receipts", "After every payout", true],
  ["InputOTP", "Verification code", 6]
]
```

## Receive actions

In React, pass `onAsk` for follow-ups or `onAction` for everything.

```tsx
import { NetraUi } from "netra-engine/ui/react";

<NetraUi
  spec={spec}
  onAsk={(text) => sendMessage(text)}
  onAction={(action) => console.log(action.action, action.payload)}
/>
```

Without React, the component dispatches a bubbling DOM event named `nxk-action`.

```ts
element.addEventListener("nxk-action", (event) => {
  const { action, payload } = (event as CustomEvent).detail;
});
```

Inside an artifact frame, the same action is also posted to the parent window as `{ type: "netra-artifact:action", action, payload }`.

| Action | Payload | Raised by |
|---|---|---|
| `ask` | `{ text }` | A button or a form |
| `emit` | `{ name, value }` | An element with `data-nx-action="emit"` |
| `diagram-change` | `{ spec }` | An edited flowchart |

> [!WARNING]
> Treat every payload as user input. A frame can send any text, so check it before you act on it.

`HtmlArtifactPreview` only accepts messages from its own frame.
