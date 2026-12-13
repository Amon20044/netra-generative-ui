# Generative UI architecture (v0.2)

How a designer thinks about an answer, and how each step becomes deterministic code
instead of model tokens. The model is expensive, slow and creative; the engine is
free, instant and exact. So the model decides **what to show**; the engine does
everything that can be computed.

```
 user question
      │
 L0   DIRECTOR        planByRules() / host planner     → ResponsePlan {intent, visual, motion, density, reuse, form}
      │               (µs, no tokens; decides "is a picture needed, does it move, how dense")
 L1   TOKENS          --nx-bg/fg/primary/accent…, spacing scale 4·8·12·16·24·32·48·64, radius, type
      │
 L2   PRIMITIVES      zero-specificity CSS classes: layout, surface, type, controls, data,
      │               alignment, scenes (sunrise, aurora…), motion (rise/pop/draw/stagger)
 L3   ICONS           [lucide:name] → inline SVG. Core catalogue in the prompt, full set opt-in,
      │               unknown names are PREDICTED (regex/token/tag scoring → top-1), never blank
 L4   COMPONENTS      NTL templates: built-in library + host + model-designed (design once, reuse)
      │               rendered from JSON by a deterministic engine (escape, caps, no eval)
 L5   BEHAVIOUR       NX runtime: player/array/tween + declarative actions (tab, toggle, copy,
      │               ask, emit) → host events → host calls an API → rerender(template, newData)
 L6   RECONCILE       server: close cut-off blocks, drop unresolvable ones, refund-safe errors,
                      add a missing visual · client: settle streaming cards, error boundary per
                      visual, icon prediction, sanitizer after every transform
```

## Principles

1. **Decide once, compute everywhere.** Anything derivable (spacing, alignment, icon
   choice, repeated markup, copies of a component, number formatting) is code.
2. **Never blank, never crash.** Every layer degrades to something sensible: unknown
   icon → closest icon; unknown template → block dropped, text kept; cut-off block →
   closed and sanitized; render error → boundary with a code view.
3. **Explain in both channels.** Markdown carries the reasoning, the visual carries the
   picture or the motion. Neither repeats the other.
4. **Tokens are the budget.** Built-in and host components, `source="data.path"` and the
   icon catalogue exist so the model writes ~10 lines of JSON instead of 150 of HTML.
5. **Extensible by data.** Presets, templates, icon sets, CSS and prompt rules are plain
   data registered through `definePlugin`; nothing requires forking the package.

## Wire protocol (flow mode)

`mode` → `plan` → [`template_define`]* → `message_start` → interleaved `message_delta`
and `artifact_start/delta/snapshot/done` → `message_done` → `done`. Template-backed
artifacts carry `template` + `data` in `artifact_start`, so a client can re-render or
clone them without the model.

## Interaction loop (dynamic data / APIs)

```
 visual (data-nx-action="ask|emit")  ──postMessage──▶  Card onAction({action, payload})
        ▲                                                    │ host calls its API / model
        └────────────── rerender(artifactId, newData) ◀─────┘  (deterministic template render)
```

## Where things live

| Layer | Files |
|---|---|
| L0 | `src/planner/plan.ts` |
| L1–L2 | `src/styles/primitives.ts`, `motion.ts`, `scenes.ts` |
| L3 | `src/icons/*` (`netra-engine/icons` for the full set) |
| L4 | `src/templates/engine.ts`, `builtins.ts` |
| L5 | `src/styles/motion.ts` (runtime), `iframe/HtmlArtifactPreview.tsx` |
| L6 | `src/server/createFlowStream.ts`, `client/useArtifactStream.ts`, `client/ArtifactBoundary.tsx` |
| Ext | `src/plugins/plugin.ts` |
