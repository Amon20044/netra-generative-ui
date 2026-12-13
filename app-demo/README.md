# Netra app demo

The app behind [netra.arisyn.studio/demo](https://netra.arisyn.studio/demo): a chat where answers arrive as charts, tables, flowcharts, forms and 3D scenes, plus the docs and the 3D Studio. It is a Next.js 16 app that runs on Cloudflare Workers through [vinext](https://github.com/cloudflare/vinext), built on [`netra-engine`](../packages/netra-engine).

Use it as a reference for wiring Netra into a real product: streaming, model choice, bring your own key, accounts, saved chats and rate limits.

## Run it

```bash
cd app-demo
npm install
cp .dev.vars.example .dev.vars   # add a model key
npm run dev:vinext               # http://localhost:3001
```

The root opens the chat at `/demo`. Without a key the app still loads, and people can paste their own key in the model picker.

## What is where

| Path | What it does |
|---|---|
| `app/demo` | the chat page |
| `app/api/chat` | the streaming route. It builds the prompt, calls the model and streams Netra blocks back |
| `app/lib/intent-engine.ts` | picks components, thinking level and layout for each question |
| `app/lib/providers.ts`, `models.ts` | model list, bring your own key, reasoning settings |
| `app/components` | chat UI: messages, composer, model picker, sidebar |
| `app/docs` | the docs site. Pages live in `app/docs/content` |
| `app/studio` | the 3D editor |
| `app/ui` | the component gallery |
| `app/mcp`, `app/api/oauth` | the MCP server and its OAuth flow |
| `worker/index.ts` | the Worker entry |
| `migrations` | D1 schema for accounts, chats and usage |

## Deploy to Cloudflare

1. Create a D1 database and an R2 bucket, then put their names and the database id in `wrangler.jsonc`.
2. Apply the schema: `npx wrangler d1 migrations apply <db-name> --remote`.
3. Add secrets: `npx wrangler secret put OPENCODE_API_KEY` and `npx wrangler secret put AUTH_SECRET`.
4. For email sign-in, onboard a domain to Cloudflare Email Sending and set `EMAIL_FROM`.
5. `npm run build:cloudflare && npx wrangler deploy --config dist/server/wrangler.json`.

## Tests

```bash
npm run typecheck
npm test
```
