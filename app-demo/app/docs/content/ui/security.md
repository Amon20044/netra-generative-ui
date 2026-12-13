---
title: Security
description: What runs in your page, what runs in a sandbox and what you still need to check.
---
Model output is untrusted input. Netra treats it that way.

## Predefined UI

The model sends data. Netra builds the HTML itself and escapes every text value. A small inline syntax is allowed in text: bold, italic, code and links. Links must be `https`. Image sources must be `https` or `data:image`. A button `href` must be `http` or `https`. Theme values are filtered before they become CSS.

## Custom UI

`Html` nodes and `Custom` blocks hold markup the model wrote. In your own page they are placed in a frame with these settings.

```html
<iframe sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer" loading="lazy"></iframe>
```

The frame has no `allow-same-origin`, so its code cannot read your cookies, storage or page. The [binding guide](/docs/ui/sandbox) shows how to handle requests from the frame and validate inputs. Scripts can make requests without a click.

## Full HTML answers

Server options control what a generated document may contain. Scripts are off unless you set `allowScripts`. External fonts and video embeds are off by default.

| Option | Default |
|---|---|
| `allowScripts` | `false` |
| `allowForms` | `true` |
| `allowInlineStyles` | `true` |
| `allowStyleTags` | `true` |
| `allowSvg` | `true` |
| `allowExternalFonts` | `false` |
| `allowVideoEmbeds` | `false` |

`sanitizeHtml` from `netra-engine/sanitizer` is available if you store or forward HTML yourself.

## Your part

- Keep provider keys on the server.
- Add sign in and rate limits to your chat route.
- Check action payloads before you act on them.
- Set a Content Security Policy, and pass its nonce to `NetraUi`, `mountUi` or `ensureUiKit`.

A valid schema does not make an answer true. Check facts that matter.
