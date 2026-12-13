---
title: Accounts and device sync
description: Sign in on a second device, restore a canvas and understand which data stays on each device.
---
The hosted Netra app uses Cloudflare D1 for accounts, sessions and chat history. R2 stores larger canvas bodies. This guide covers the app in this repository. Embedding the npm renderer does not sign visitors into Netra.

## Sign in

1. Choose **Try Netra** and enter your email.
2. On first use, enter the six-digit code from your inbox and set a password of at least 15 characters. The referral question is optional. An older account without a password follows this same flow.
3. On another device, use the same address and password. Choose **Forgot password** to verify the address by email and set a replacement. A password change ends other sessions.

The browser receives an opaque, HTTP-only cookie with a 30-day lifetime. Sign out from **My account** on shared devices. The email-first form reveals whether an address has a password. The lookup is rate limited. Consider a uniform response if account membership needs to stay private.

## Restore a conversation

After sign-in, the app requests the account's chat list and fetches changed conversations and their canvas bodies with up to three requests in flight. It prioritizes an open chat link. Returning to the tab or reconnecting starts another check. Selecting a conversation doesn't change its saved timestamp.

| Data | What to expect |
|---|---|
| Messages, saved visuals and 3D scene source | Available to the same account after a successful cloud save |
| Pending edits | Can remain local until the save completes |
| Unsaved camera position, open panels and live tool activity | Temporary viewer state |
| Provider credentials | Configure on each device |

A chat URL identifies a conversation. It does not grant access. Concurrent edits from two devices do not merge automatically. Wait for saves before switching devices.

## Run your own app

Use the D1 migrations in order, including `0003_signin.sql`, and bind `DB`, `CANVASES` and `EMAIL` in your Worker. Configure the sender you verified as `EMAIL_FROM` and a private, random `AUTH_SECRET` in Worker secrets. Serve the app over HTTPS. The browser calls the same origin for sign-in and sync.

For local tests, use `npm run dev:accounts` and an address ending in `.test`. This mode shows a development code locally. It doesn't deliver email. Use `npm run test:experience` with the app running to check two isolated browser profiles, a restored canvas, search order and sign-out.

## Verify a deployment

Create an account, save a conversation with an interactive visual, and reopen it in a fresh browser profile. A second account should get an empty history and no access to the original canvas. Reset the password and check that the earlier session no longer works. Keep test mail, API keys and raw session tokens out of analytics.
