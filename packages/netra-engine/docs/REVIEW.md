# The review harness: check, correct, update, delete

Every visual is reviewed after it is written. The point is that a model's first draft is allowed to be imperfect; what the reader sees is not.

```
model writes ─► visuals finish ─► rules run (microseconds, no tokens)
                                     │ clean ─► nothing else happens (no extra call, no delay)
                                     ▼ findings
                     deterministic fix? ─► artifact_replace
                                     ▼ no
                     model rewrite (≤ 2 visuals, 25 s each) ─► accepted only if it scores strictly better ─► artifact_replace
                                     ▼ broken beyond repair
                                artifact_remove          ──► review (the verdict)
```

## Protocol (additive; older clients ignore unknown events)

| event | meaning | client effect |
| --- | --- | --- |
| `artifact_replace` | correction/update: same `artifactId`, new `html`, `reason`, `revision` | content swaps in place, same position |
| `artifact_remove` | deletion: `artifactId`, `reason` | visual and its slot are dropped |
| `review` | verdict: `findings[]`, `fixed`, `removed`, `by: "rules" \| "model"` | `useArtifactStream().review` |
| `stage` (`id: "review"`) | progress while a model repairs | "Checking the visuals..." |

## Rules (`src/review/rules.ts`, `REVIEW_RULES`)

The same list is the reviewer, the repair prompt, and the SELF-CHECK paragraph the generation prompt carries, so the model is told the rules before it writes.

| rule | severity | catches |
| --- | --- | --- |
| `empty` | error | a block with nothing to show (removed if unfixable) |
| `prose-leak` | error | Markdown headings or code fences inside a visual (fixed deterministically) |
| `placeholder` | warn | lorem ipsum, `[insert ...]`, TODO |
| `script-syntax` | error | scripts that would not even parse |
| `sandbox-api` | error | `fetch`, `XMLHttpRequest`, `WebSocket`, `localStorage`, cookies, `alert/confirm/prompt`: the sandbox blocks them and the script would throw |
| `missing-element` | error | a script looks up an id that is not in the markup (a control or output that never works) |
| `dead-controls` | warn | buttons/inputs with no handler |
| `form-reload` | warn | a form that submits and reloads the frame |
| `no-interaction` | warn | a visual the reader can only look at (whole-answer check, from the director's plan) |
| `no-motion` | warn | nothing moves when the plan asked for animation |
| `wrong-medium` | info | 3D requested but missing, or 3D used where a flat UI/chart was chosen |

The renderer owns the markup of template-backed components, including `scene3d` and `quiz`. Only a removal rule such as `empty` can discard a component. For custom HTML, the model can return exact edits or a full visual. The server evaluates the sanitized candidate and keeps the original when an edit fails or the rule score does not improve.

For authored 3D scenes, a geometry finding triggers a critic call with the affected scene, its measured defects, and three text views. The server buffers the reply, validates its target, and checks the patched geometry before publishing a replacement. The browser can separately test motion, interactions, and rendering. Setting `review3d: 0` disables server geometry repairs. Geometry review defaults to two proposals and stops at the first round without a measured improvement. Explicit user edits still run. Set `retryEdits: false` to skip correction calls for failed scene and HTML edits. For deterministic checks only, combine `review: { llm: false }`, `review3d: 0` and `retryEdits: false`, or apply the fast agent preset. Leave browser review off as well.

## Options

```ts
createArtifactStreamResponse({
  review: true,                       // default; false turns it off
  // review: { llm: false }           // rules and deterministic fixes only
  // review: { maxRepairs: 3, timeoutMs: 40_000, rules: [...REVIEW_RULES, myRule] }
});
```

A rule is `{ id, severity, guidance, check?, checkAnswer?, fix?, removeIfUnfixable? }`. Rules are pure string checks, so they run in Workers.

## The browser loop for 2D visuals

Off until the client gets `visualReview: { endpoint }`. Serve the endpoint with `createReviewResponse`. It runs after the server rules above.

1. **Inspect** (`src/iframe/designProbe.ts`). A hidden sandboxed frame measures the visual and each control state: errors, overflow, clipping, overlap, alignment, stretched badges, cramped blocks, contrast, `NaN` and debug JSON. It also draws pictures of the frame.
2. **Edit** (`src/server/polishReview.ts`, `src/artifacts/lineEdits.ts`). A vision model gets the numbered source, findings and pictures. It works on a copy over several turns with line tools: read, grep, edit, insert, delete, replace, element, write, revert, done.
3. **Judge.** The working copy replaces the shown version only if it adds no errors, its measured score is no worse, its content (`lostContent`) and figures (`changedFacts`) are kept, and a blind comparison by another model prefers it. With no verdict, the measured score must be strictly better.
4. **Stop** when the reviewer is done, progress stalls or `maxIterations` is reached. The best version stays, and `original` holds the first draft.

`reviews[id].passes` records every pass, kept or refused, with the reason. `onReviewed` reports the result for telemetry. Set `design: false` for basic repairs only. Server `sanitize` options apply to every candidate.

Limits: the inspector is also the acceptance signal, and most kept passes in our sample were kept on judge preference. See [`benchmarks/ANALYSIS.md`](../../../benchmarks/ANALYSIS.md).

## Guarantees

- It can only improve an answer: a rewrite is accepted only when its rule score is strictly lower; failures, timeouts and junk keep the original.
- A clean answer costs nothing: no extra model call, no delay.
- Everything is streamed, in order: the original finishes first, then corrections, deletions, and the verdict.

## Choosing the medium (smart intent)

The director (`docs/DECISION-GRAPH.md`) picks exactly one **medium** per answer: `text`, `ui`, `chart`, `quiz` or `3d`, and states in the prompt that the answer must be animated **and** interactive. When the rules are unsure (a bare question with no signal: "tell me about the human heart"), `confidence` is `low` and, with `smartIntent` on (default), one tiny model call (4 s deadline, temperature 0) returns `{medium, animate, interactive, narrate}`. The model's answer is merged over the rules; the user's refusals ("text only", "no animation") always win; failures keep the rules.
