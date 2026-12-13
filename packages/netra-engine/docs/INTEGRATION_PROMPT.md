# One prompt to integrate `netra-engine`

Paste everything below into your coding agent (Claude Code, Codex, Cursor…) at the root of the project you want to add generative UI to.

---

You are integrating **netra-engine** (generative UI: Markdown answers with animated visuals, formulas and real-time 3D woven in) into this project. Work in small verified steps and report what you changed.

## 0. Understand the project first
Read `package.json`, the framework (Next.js / Vite / Workers / other), how chat or model calls are made today, the styling system and the theme tokens (background, foreground, primary, accent, border, surface, radius, font). Do not rewrite what already works.

## 1. Install
`npm install netra-engine` (peer deps: react, react-dom ≥ 18; the package has zero runtime dependencies). If the project uses Next.js on Cloudflare/vinext, add `netra-engine` to the bundler's `transpilePackages` only if resolution fails.

## Choosing the generation path

For a short, interactive lesson or a data table, check whether the installed package exports `netra-engine/openui`. If it does, follow `docs/OPENUI.md` in the package. Install the optional OpenUI and Zod peers only for this path. Use one reader per stream, pass text deltas, finish the stream and keep the last valid frame on errors. Never execute model-supplied code.

Start with `createOpenUICatalogue({ enabled, extensions })` and include only components the host can render. Try `resolve(input, { rules, model: false })` for existing data. On a miss use the same catalogue’s prompt and reader if generation is enabled. Render through `netra-engine/openui/react` and map the host’s design tokens once. For custom 3D, mount the stage early, share one pivot per rotating group and verify direction and contact points. Keep generation separate from replay.

For broad chat, preserve the project's current model and use the Flow integration below. When latency matters, use the fast preset from `netra-engine/agent`, leave browser review off and test that a rejected edit never changes the prior scene. Put `space` before `parts` in streamed scenes. Verify one text answer, one interactive result and cancellation before handing back.

## 2. The start point: one route
Create the chat route using `createArtifactRoute` from `netra-engine/server`. Provide only:
- `generateTextStream({ system, messages, temperature, abortSignal })` returning an `AsyncIterable<string>` from the model the project already uses (for the Vercel AI SDK: `streamText({ model, system, messages, temperature, abortSignal }).textStream`).
- `allowScripts: true` (needed for narration, charts, 3D, formulas) and `allowForms: true`.
- `theme` and `styleProfile` copied from the project's real tokens, so visuals look native.
- `followUps: true` only if you also wire step 3's `onAction`.
- Optional: `search: wikipediaSearch()` (keyless research) or a function wrapping the project's search API.
- Optional: `instructions` with the product's tone and domain rules; `plugins` for brand CSS/components/icons.
Never put API keys in client code. Validate and rate-limit the route like any model endpoint.

## 3. The end point: the chat surface
Use `ArtifactChat` from `netra-engine/client`, or compose `useArtifactStream` + `ArtifactMessage` + `HtmlArtifactCard` for a custom layout. Render flow answers from `message.parts` (text and visuals in order). Wrap each visual in `ArtifactBoundary`. Pass `theme` to the card so the iframe matches the host. Handle `onAction({ action: "ask", payload: { text } })` by sending `payload.text` as the next message. Optionally show `stages` (research progress and sources) and `plan`.

## 4. Do not rebuild the middle
Director, research, components, icons, 3D, formulas, reconciliation and the sandbox are built in. Customize through options only: `planner`, `pipeline`, `agents`, `templates`, `plugins`, `preferences`, `instructions`, `materials`/assets via `registerEngineExtension`. Expose user preferences (animation, narration, 3D, research) in settings and send them as `preferences`.

## 5. Rules you must follow
- Generated markup renders only through `HtmlArtifactCard` (sandboxed iframe, `allow-scripts` only). Never `dangerouslySetInnerHTML` model output; never add `allow-same-origin`.
- Do not allow external hosts beyond the package's pinned CDNs.
- Keep scene specs, LaTeX and search results as data; never `eval` anything from a model.
- Keep spacing on the 4/8/12/16/24/32/48/64 scale and use the host theme tokens.

## 6. Verify
Typecheck and build. Then send these through the real route and look at the result: `hi` (plain text), `explain how bubble sort works` (animated step-through), `explain how a SpaceX Falcon 9 works` (narrated 3D, rotate it, press Explode), `plot sin(sqrt(x^2+y^2))` (surface with a formula), `explain this with no animations` (still visuals, no motion), `euler's identity` (typeset formula). Run `npm test` in the project; add a test for your route's validation.

## 7. Report
List files changed, options set and why, anything you could not verify, and how a teammate turns each feature off.
