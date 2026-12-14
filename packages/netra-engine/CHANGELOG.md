# Changelog

All notable changes to `netra-engine` are documented here. This project
adheres to [Semantic Versioning](https://semver.org/).

## 0.3.2

This release removes guessing from the 3D engine and the UI kit. A scene now means exactly what it says. Anything the engine cannot honour is reported back with numbers, never quietly changed into something else. Several changes break old behaviour, listed first.

### Breaking

- **Coordinates are declared, never inferred.** A child's `pos` and `rot` are offsets in its parent's frame, as in three.js. A scene that writes scene positions declares `"space":"world"`. Anchors, spans, mates and `axis` mean the same in both. The old guess of which space a model meant, from part names and how close parts sat, is gone. World input is converted to parent-local once, so the saved graph and every edit tool work in one space.
- **Nothing is substituted.** An unknown part type, a part whose parent or anchor does not exist, a parent cycle and a part that names itself as parent are dropped and reported. A scene with no buildable parts is an error, not a stand-in shape. A failed `proc` generator draws nothing and reports `generator-failed`.
- **Assets match by exact id.** `predictAsset` takes an asset id or a listed alias only. Words around it ("steam locomotive", "system design diagram") no longer pick an asset.
- **Removed heuristic exports:** `verifiedModel`, `verifiedModelNote`, `VERIFIED_MODELS`, `cleanStage`, `exactFixes`, `fixRotors`, `honourRequestedOrigin`, `rigPattern`. Their behaviour (fixing rotors, mirroring missing twins, snapping details, dropping duplicates, moving hinges to the origin, swapping in tested models) is gone with them.
- **One placement and one orientation per part.** Precedence is span, then mate, then at, then pos for placement, and span, then mate, then axis, then quat, then rot for orientation. Every ignored field is reported. `roll` turns a part about its main axis.
- **Motion is literal.** A spin with no pivot turns about the part's own centre, copies made by an op included. A rig `turn` with no `at` turns each target about its own centre. Shared pivots are written with `at` or by parenting to a hub.
- **The viewer no longer re-aims or re-skins models.** An end-on view stays end-on (the inspector says so). Only `role:"enclosure"` or `seeThrough:true` makes a part see-through.
- **`netraPromptFor(sections?)`** takes the sections to include (`scene3d`, `series`, `diagram`, `meshEdits`). With no argument it returns the full prompt. It no longer guesses sections from words in the question.
- **A model planner decides, refusals included.** When a host `planner` answers, its medium and features stand. What the user declined comes from the planner's new `declined` field (`visuals`, `3d`, `animation`, `narration`, `followUps`, `quiz`, `research`), read in any language, and the vetoes apply to that reading. The English keyword reading of refusals and greetings is only the fallback when there is no planner or it gives no answer. Host preferences and capabilities apply as before. A planner that sets `intent:"chat"` keeps a plain answer plain under `visuals:"always"`. `createModelPlanner` asks for `declined` and now sees the last four earlier messages.
- **A headless lathe is revolved as the viewer draws it.** An open profile that does not start and end on the axis is an open surface, as `THREE.LatheGeometry` draws it, no longer silently closed to the axis. Mass, volume, export and the inspector change for such profiles.
- **Scene patches follow one contract.** In `update`, a `null` value in `set` removes the field, as in a JSON merge patch. Setting a placement field (`pos`, `at`, `span`, `mate`) replaces the part's other placement fields, and setting an orientation field (`rot`, `quat`, `axis`) replaces the other orientation fields, so an edit never leaves two competing poses. Turning a part that a span or mate places is refused with the fix (give its placement too). `"space"` in an update is refused: it belongs to the scene. `add` with an `asset` takes the point in `pos`. `at` is always an anchor. `{"op":"scene","set":{"space":"world"}}` declares that the children's numbers written so far were scene positions: they are read that way once and stored parent-local. It is the patch form of a new scene's `"space":"world"`, and the only way the frame of stored numbers changes.
- **UI kit (2D):** a Badge or table cell gets a tone from the exact tone aliases (`good`, `bad`, `warn`, ...) or from a column's `tones` map, never from English status words. Table columns get their type from the values, never from header names, and take `signed:true` for a coloured sign. A Stat's direction comes from `direction` or the value's leading sign, never from the word "down". Steps statuses are an exact alias map. A Form drops an extra button only when it repeats the submit label exactly.

### Fixed

- A scene written in scene positions (`"space":"world"`) gave every child oriented by `axis`, `span` or `mate` an extra rotation beside it, then reported its own addition as a conflict ("give one orientation"). Those relations state the orientation in world terms in both modes, so they are now kept as written and nothing is added.
- The inspector tested an SDF, capsule or extruded container in scaled units against its unscaled shape, so a part inside a stretched shell (a turtle's head under its carapace) was missed. The container's `scale` is now divided out first.
- The sight test for labelled parts skipped every part that moves. A part that moves in place (spin, swing, pulse, beat, bob) is now judged where it rests, as the inside test already did. A part that travels is still not judged.
- The SDF cleaner dropped what it could not read without a word: an ellipsoid written with `"r":[x,y,z]` was drawn as the default half-unit ball, and a `mods` list on a primitive vanished. Every field a node does not read, every mistyped or clamped value, every missing size (the default drawn), every dropped child and every exceeded limit is now reported with the part's id, and a primitive keeps only the fields it reads.
- Bullet train asset: the windscreen sat under the nose bevel and could not be seen. Its pose now comes from the nose outline.
- `pokes-through` took a lathe for a hollow tube whenever its smallest and largest radii were close, so a solid tapered tower "had a wall" and its own cap, door and windows poked through it. Whether a part sits in the air a lathe encloses is now read from the profile (even-odd, at the part's height), the wall is taken at the height of each point that reaches out, and the reach is measured on the part's mesh instead of its box corners, which made a round part look 41% wider than it is.
- A UI kit page with no host theme drew near-white text on white panels: the primitives defaulted to dark-scheme colours while the kit's panels followed the light scheme. The primitives' foreground and background now follow the scheme with `light-dark()`, and the frame declares the scheme that matches the host palette (a named `colorScheme` first, then the background's luminance, then the foreground's).
- The frame preloaded the shader library (TSL, about 1 MB) when the page named certain assets. It now preloads it when a scene has a `shader` part, the only thing that uses it.
- A radio group with no `value` checked its first option, so a quiz showed an answer for every question before the person chose. A choice now starts empty, unless a live formula on the form reads that field, in which case it starts on its first option so the result shown matches a visible choice.
- The streaming preview (`ProgressiveUi`) waited for the whole block when a container's children were written as one list (`["Stack", null, "start", [[...], [...]]]`) or the root was a list holding one container (`[["Stack", ...]]`). It now shows each child as it closes. Which components count as containers comes from the signatures (a container whose arguments are all scalars, so a Lab's controls are never shown as children), and a container's arguments are named from its signature, replacing a fixed list and a rule written for Grid.

### Added

- `ArgSpec.item` describes the entries of an array argument as a tuple of fields, a last `nodes` field taking the rest. `checkUiTuples` validates the entries and the components inside them, and the normaliser expands tuple entries from the same description. Tabs uses it, so the components inside each tab are now checked, and the Tabs case in the normaliser is gone.
- `normalizeScene3DReport` reports every input it could not honour: unknown properties, invalid materials, colours, shaders, roles and entities, out-of-range values with the value used instead, clamped scales, truncated lists, modifiers and edits that do not apply (with the reason: an edit wins, the type takes none, or an entry is not a known modifier), and invalid animation fields. Each has kind `lost` (the model gets one corrective round) or `fixed` (only reported).
- `mate` placement: put one part's anchor on another's, with an optional offset and twist.
- Attachments resolve in dependency order, so declaration order no longer matters. The tests check the resolved hierarchy against `THREE.Object3D` at any depth and angle.
- `MAX_PARTS` (320) is shared by the normalizer, the graph and both viewers. Going over it is an error, never a silent cut.
- Inspector rules: `detached-child` (a child that does not touch its declared parent), `coincident-copies` (identical parts in the same place) and a geometric `self-spinning-copies` (a co-circular ring of same-shape parts each spinning about its own centre). `hidden-label` tests the true outline of an extruded part.
- Viewer: Khronos PBR Neutral tone mapping, real shadow maps from the key light, one shared light rig for every viewer, and a stage that follows the host page's light or dark background.
- `ProgressiveUi` in `netra-engine/parser` previews complete children of a UI block while it streams, with no invented closing braces.
- The 3D prompt states that every angle is in degrees (three.js itself uses radians, and models wrote radians), that a hex colour goes in `color` and never in `material`, and which seven part types take modifiers.
- `hidden-label` also casts rays: a labelled part is reported when no sight line from any of 26 directions escapes past the parts of other groups, sampled over its real surface (area-weighted), with the covering parts named. Animated parts are skipped. `raycast` is exported from the analysis kernel.
- Modifier lists are capped at `MAX_MODIFIERS` (12). Unknown entries are skipped and reported, as is the cut.
- The geometry review counts what can be measured again after a patch: the inspector's issues plus every loss that is still in the stored scene (an op naming a missing part, a field `set` cannot change). Inputs dropped while building, which leave nothing to re-measure, are sent back apart. A correction of those lands if it adds no measured problem, and the trail says it was answered, not that it was fixed. An invalid patch goes back with its exact errors for another round. A valid patch that does not lower the measured count ends the review. Before this, a correction could never land and the trail could report "fixed" when nothing changed.
- `op set` changes a copy's own fields (size, look, motion and the rest). It never moves, re-parents or re-types a part, and each such key is reported. Before this it passed its own `op` and `of` keys through as part fields and dropped `size`.
- A patch whose `op` is not a string is reported as such (an op definition goes in `opdef`).
- Patch errors name what is missing: a patch without `id` says so, and an id that belongs to a copy made by an op names that op and says to change the op or the part it copies. `describeScene` shows each node's placement as written (`pos [..] in <parent>`, anchors, spans, mates, rotations) beside its world measurement.
- Invariant tests: renaming parts, reordering them, translating the scene, local versus world authoring, anchor residuals, idempotence, broken references and streaming parity.
- `createModelAdapter` reads a provider's stream or response as it is: OpenAI Chat Completions and Responses, Anthropic Messages, Gemini and the Vercel AI SDK (`textStream`, `fullStream`, `generateText`). Only answer text is kept. Reasoning, thinking, tool calls, usage and lifecycle events are skipped, and an error event stops the answer with the provider's message. An object of no known format throws a `TypeError` naming its keys. Plain text and text streams work as before. `textOfModelEvent` and `textOfModelResponse` are exported.
- `buildScene3dRule()` is exported from `netra-engine/server`: the 3D scene guide models are given, generated from the installed engine's tables.
- The `netra-engine` and `text2three` agent skills stand alone. They name only what ships in the package, read the 3D format from `buildScene3dRule()` and the limits from the package's constants, and check every scene with `normalizeScene3DReport` and `inspectScene`. They cover local and scene coordinates, the patch contract and provider streams.
- Netra PartStream (`benchmarks/partstream` in the repository): a benchmark for generative 3D that anyone can run against an OpenAI-compatible endpoint. It records time to the first part on screen, the whole scene, tokens, model calls, problems measured before and after review, and whether each scene draws and moves, against the same model writing a three.js page.


### Benchmarks (repository, not in the package)

- A leaderboard (`benchmarks/leaderboard`) scores 2D, 3D and a combined engine board per area from the committed results, with the reason for every area it could not measure.
- The head-to-head run gained Netra's component prompt as a fifth format and a checklist grade for every answer. Netra validity there and in the OpenUI track now counts only the strict signature check. HTML and layout blocks are marked not checked instead of valid.
- `H2H_RAW` and `OPENUI_LIVE_RAW` point the offline steps at raw answers kept outside the repository. Scoring with no raw answers stops and leaves the committed results as they are.

## 0.3.1
- Carousel is now a real gallery. Slides snap, glass arrows sit on the photo, a counter shows where you are and a thumbnail strip follows along. Keyboard and swipe both work, and reduced motion is respected. A photo that fails to load shows a calm placeholder, never a broken image. It takes children, `slides` or `images`, and answers to ImageGallery, Photos and Slideshow.
- Fixed Carousel, Collapsible, Dialog, Sheet, Popover and Drawer drawing their children twice.
- Charts take `xLabel` and `yLabel` axis titles. A currency sign given as the unit reads before the number ($400, never 400 $).
- Form controls take `name` and validation `rules` (required, email, url, minLength, maxLength). Select takes a `placeholder`, Input takes a `kind` (email, url, tel, password, number), Textarea takes `rows`. Form takes extra `buttons` beside submit, and an extra Submit that repeats the real one is dropped.
- A Chart inside a Card that repeats the card's title drops its own and sits on the card without a second frame. Photos side by side in a Grid share one crop.
- `buildUiOnlyPrompt()` gives a component-only system prompt for apps that want one UI block and no prose.
- Tuples are read more forgivingly: a props object can sit anywhere (`["Stack",{"gap":"lg"},...]`), a number written as a string fills its number slot, trailing `null` padding is a skipped slot, a root list of components is a Stack, and a stray closing bracket after a UI block is dropped instead of shown as text.
- Benchmarks: OpenUI's official seven scenarios, offline (their committed samples) and live (their prompts). See `benchmarks/openui-official` in the repository.

## 0.3.0
- New package name, `netra-engine`. Update your imports and reinstall. Existing flow tags still work.
- Stream text and UI with `netra-engine/parser`. Recover missing wrappers and renderer attributes using the component catalogue, with explicit limits and diagnostics.
- Fade the edges of cropped artwork with `edgeFade` on Stat, Image and Lab.
- Line and area charts fill from the line down to the bottom of the plot, fading to nothing at the edge. Stat sparklines get the same fill.
- Flowcharts place each box under its parents and route links that skip a row through open space, never through another box. Rows fit the frame on phones.
- Every flowchart box gets a real icon: a wider word map (checked against the icon set in tests), then a role icon (start, branch, end) instead of a letter.
- `highlightCode` and `codeFamily` are exported from `netra-engine/ui` for coloured code blocks.

- Netra UI (`netra-engine/ui`, `netra-engine/ui/react`): a JSON component catalogue with predefined layouts (Dashboard, Report, Compare, Detail, Guide), sortable tables, SVG charts, editable flowcharts, forms that ask follow-ups, `NetraUi`, `mountUi`, `renderUi` and theming that follows the host page. See [docs/ui.md](docs/ui.md).
- `registerIcons` adds your own SVG icons, recolored by the theme.
- OpenUI Lang gained `Ui` (predefined, data only) and `Custom` (sandboxed code) blocks. Empty blocks are left out, and valid blocks still render when another block is broken.
- Added the optional [OpenUI Lang catalogue](docs/OPENUI.md) for streaming lessons, charts, diagrams, sketches, assemblies, gear controls and tables. Includes React slots, component flags and rule-based rendering.
- Added incremental scene previews, a backpressured run writer and an optional D1-compatible queue adapter.
- Updated locomotive wheel placement, reference-plane mirrors, signed spin axes, phase, camera framing, Explode/Contract and caption layout.
- Fixed world-space previews, assembly edits, hierarchy inference with missing dimensions and truncated gear geometry. Gear pairs accept independent `teeth`, `driven` and signed input `rpm`.
- Geometry review now defaults to two rounds in full mode and one in balanced mode. It stops on the first stall. Use `retryEdits: false` to skip model correction calls for failed edits. The fast and off presets disable them.

## [0.2.0-beta.2]

The package becomes a modular drawing agent: every capability is a switch, and every answer is a persisted, resumable run with narration, a live task graph and a tool gateway.

### Added

- **Run layer (`netra-engine/agent`).** `createDrawingAgent({ modules, tools, log, narration, detached })` wraps the existing pipeline.
  `agent.respond(options)` (or `begin` + `configure` + `stream`) returns an SSE stream in the **run protocol**: one envelope
  (`event_id, run_id, seq, timestamp, type, channel, source, payload`) over four channels (`narration`, `execution`, `artifacts`, `control`).
  The answer's own events travel losslessly in `payload.legacy`, so `readArtifactStream` and existing clients keep working.
- **Persist, then broadcast; replay by sequence.** `EventLog` interface and `MemoryEventLog`; `GET ?id=&after=` resumes or replays a run;
  `readArtifactStream(response, signal, { onRunEvent, resume })` reconnects from the last `seq` with no gap or duplicate.
  `createRunRoute({ agent, owner })` provides the `GET` (resume) and `POST` (cancel, approve, reject) handlers; runs are owner-scoped.
- **Modules with ON/OFF switches.** `director`, `research`, `swarm`, `build3d`, `visualGuarantee`, `repair`, `tools`, `events`; presets
  `full`, `balanced`, `fast`, `off`; `resolveModules`, `applyModules`, `parseModuleOverrides` (safe for request bodies), `MODULE_TOGGLES` for settings screens.
- **Granular repair switches.** `ReviewOptions.deterministic` (rules' own fixes) and `ReviewOptions.remove` (delete unfixable visuals), beside
  the existing `llm`; `repair.geometry` sets the 3D review rounds (0 = off).
- **Tool gateway.** `ToolGateway`: discovery, JSON-schema validation with deterministic then bounded model repair, per-call authorization,
  approvals, rate limits, timeouts, retries, caching and in-flight de-duplication, idempotency keys, controlled parallelism, cost-aware
  routing with fallback, result compaction behind a `ref`, and `tool.*` events. `searchTool(search)` wraps any `SearchFn`; research uses it automatically.
- **Manager narration.** `RunProjector` writes first-person sentences from real events only (deterministic, no model call). `narration: { level, format }` customizes or silences it.
- **Live task graph.** `graph.updated` events and `RunState` (`reduceRunEvent`, `foldRunEvents`, `summarizeRun`, `layerNodes`); stage events carry `needs`
  (a specialist's `dependsOn`), so dependency edges are real. The reducer ignores already-applied `seq`, so replays never double-apply.
- **Control plane.** Server-side cancel (aborts every model and tool call, ends with `run.cancelled`), approve/reject for gated tools with an expiry.
- **Client.** `useArtifactStream({ runEndpoint })` returns `run` and `runCommand`; `stop()` cancels on the server; each message carries its `run`.
  New `RunWorkspaceView`: live sentence, progress, Stop, approval card, task graph, tool calls, and a technical inspector (seq, latency, attempts, cost, event log).

- **Real diagrams with Mermaid (`netra-engine` diagram API).** `<pre class="nx-diagram" data-title="…">` renders sequence, ER, class,
  state, flowchart, mindmap, gantt, timeline, git and architecture diagrams with Mermaid 12.3 (ELK layout for large graphs; Lucide and
  brand-logo icon packs), themed from the frame's own tokens. Tone classes (`accent`, `good`, `warn`, `bad`, …), a titled header with
  a kind chip, entrance motion, hover that lights a node's edges, a readable-size / whole-diagram toggle, and `NX.diagram(el).highlight()`
  for stories. A broken diagram shows an error card and reports to the repair loop. `createDiagramStage()` (default pipeline) asks for
  real diagrams when the reader asks for UML, ER, sequence or flow charts; a diagram written outside a block is promoted to its own block.
  Exports: `configureDiagrams`, `usesDiagram`, `protectDiagramSource`, `buildDiagramHead`, `buildDiagramStyles`, `DIAGRAM_ASK`, `diagramKindsAsked`.
- **Pipeline stages can overlap.** `PipelineStage.concurrent` starts a stage without waiting for it; `speculative` prefetches a stage
  before the plan confirms it (aborted if unused). Research takes its own fast `generateText` and a `briefTimeoutMs`. Time to the first
  written line on a typical visual answer fell from about 11.6s to 5.8s.

- **Design director (`designer` option, `design` module).** An enhancer call designs each flat interface before it is written (job, layout, how each piece of data is drawn, the hero, the tonal moment, interaction, craft details, what to avoid); the brief joins the writer's instructions. Starts during intent, skipped for text, 3D and quizzes, never fatal.

### Changed

- **The prompt was revamped (55.2K to 53.1K characters with everything on; gated 3D prompts 48.2K to 43.9K) without dropping an instruction.** Spacing, layout safety, UI craft and visual design are one DESIGN SYSTEM (their repeated and conflicting rules merged); CSS motion classes and recipes are one line; the icon catalogue lists each name once; the 3D section states shaders, modifiers, materials and repeat ops once each.
- **Design for screenshots, not flat cards.** The old recipe (an icon tile, a title and a row of identical boxes; no gradient; 12px radius) is replaced by: plan each block first, choose a layout archetype (bento of unequal tiles, hero + drawn chart, time axis, flow, diagram), draw data in its natural form in SVG, a real type scale up to a 40-56px hero, tinted inner blocks, one tonal tile, pill actions.
- **Live, not a mockup.** Every control must work from one data object (switch, recompute, run); the first state is painted in markup so the visual builds live while streaming. The 2D polish reviewer and judge enforce the same bar.
- The default style preset's notes match the new design language.
- **3D can be switched off completely** (`scene3d: false`, module `build3d.enabled`): no 3D rules in the prompt, about 24K characters fewer.
- **`NX.geo`**: scales, nice ticks, smooth non-overshooting paths, areas, arcs, rings, points on curves and number formatting, so charts are computed, not guessed.
- **Theme `palette` and `tokens`**, and kit colour tokens `--nx-c1..c6`, `--nx-good/warn/bad`, `--nx-surface-2`, `--nx-on-primary`.
- **`ComponentLibrary`** (`componentLibrary` hook option): components the model designs are kept on the device and the relevant ones are offered back (indexed by meaning, no scan), across sessions.
- The design system adds hierarchy, CSS grid vs flexbox, and "write whatever repeats once".
- **`NX.graph`**: diagrams (system design, workflows, DAGs, ER) from markup, laid out by the engine: layering, crossing reduction, groups, wrapping on phones, curved labelled edges, cardinality, flowing packets, highlight for walkthroughs.
- **Measured balance and responsiveness**: seven new inspector checks (`unit-wrap`, `label-gap`, `uneven-controls`, `uneven-rhythm`, `split-figure`, `legend-mismatch`, `odd-ticks`) and a 540px pass beside the reader's width and 360px.
- **Ratio tokens and layout pieces** (`--nx-fs-1..8`, `--nx-pad`, concentric `--nx-r-inner`; `nx-tile`, `nx-inner`, `nx-bento`, `nx-split`, `nx-hero`, `nx-unit`, `nx-legend`). Kit fixes: sliders sit 8px under their label, muted text meets 4.5:1 on inner blocks, the eyebrow is sentence case.
- Design rules distilled from Anthropic's frontend-design guidance: check the plan against the generic version, boldness in one place, structure that carries information, one orchestrated motion moment, plain exact-action copy, remove one accessory before finishing.
- The design step writes a shorter brief and is skipped quietly when slow; a failed step is described in plain words, never with raw error text.
- Plain-language switch labels and workspace text (no tool ids or technical terms in the default view).

### Fixed

- **Frames are as tall as their content, no taller.** Frames are measured by what they draw (body and children with margins, fixed layers
  skipped), never `scrollHeight`, so they shrink as well as grow and re-fit at any width; blank space under short answers is gone.
- Mermaid sequence diagrams are no longer cropped at the bottom (the view box is fitted to the drawn content).
- Host-side frame sizing no longer uses `new Function`, which Cloudflare Workers and strict CSPs reject during server rendering.

### Notes

- The default log is in memory (per process). A deployment that must resume across restarts or isolates implements `EventLog`; `detached: true`
  keeps a run going after the client leaves, on hosts that allow it. See `technical-doc.md` in the repository root.
- Fixed while building this: an anonymous caller could replay or command a run that had an owner; owned runs now require the same owner.

## [0.2.0-beta.1]

Generative UI becomes editable like 3D, the self-check loop gets stronger, and the 3D engine moves the way a person would rig it.

### Added

- **CRUD for generative UI.** A visual already on screen is changed in place: `<netra-ui edit="ID">[edits]</netra-ui>` with exact
  `find`/`replace` edits or element edits by id (`replace`, `inner`, `text`, `insert`, `remove`, `attr`), or `{"op":"delete"}`.
  The client sends the last few visuals beside the messages (`visualSources`); the server applies, re-sanitises and streams back an
  `artifact_replace` for the same id. Edits that miss go back to the model with the current source and the closest matching line,
  until they apply (bounded). `applyHtmlEdits`, `locateElement`, `visualEditingContext` are exported.
- **The visual review loop fixes in place.** The reviewer answers with exact edits (`<edits>[...]</edits>`) instead of rewriting the
  visual, so working parts stay byte-for-byte; a full rewrite remains the fallback. Default rounds: 3 (was 2), capped at 8.
- **Keyframe-aware 3D tester.** Scenes with a timeline are sampled at up to six key times through the camera a viewer would have while
  it plays (`api.timeline.sample(t)`), with every group's world position: parts that leave the view, sink below the ground, or a
  timeline that never moves are reported with times and coordinates, and fixed by the builder.
- **Small host data goes in whole.** Payloads under 6 KB reach the model as exact JSON (never invent, rename or drop values); larger ones
  stay shape-only with `source=` binding.

### Changed

- **Placed at an anchor = attached.** A part placed with `at: "@id..."` becomes that part's child (unless it has a parent, `attach:false`,
  or it would loop), so moving, exploding or animating the base carries it along. The Falcon 9 asset now has a real hierarchy (engines,
  legs, grid fins and interstage ride the first stage; the fairing rides the second).
- **A story drives its timeline.** With steps and a timeline, steps without `at` are spread over the timeline, and nothing moves until the
  reader presses play: at rest the whole model is shown, still, framed by the fitted camera (camera keys apply only while playing).
- **Shadows only where things stand.** The contact shadow is drawn for vehicles, buildings, furniture, people and machines on a base;
  floating subjects (organs, cells, molecules, planets, graphs, aircraft) get none. `floor: true | false` overrides.
- **Labels avoid the chrome.** Callout columns start below the view toolbar, balance themselves on tall thin models, and a part hidden
  behind the caption gets no leader line. The idle turntable pauses while a mouse is over the model.
- **Steps are a flowchart.** The built-in `steps` component draws coloured nodes (with an optional lucide `icon`), a connector with
  arrows and step cards.
- **The agent trail is one quiet line.** A spinner and the current step while it works; the agents and total time when done
  (repeats become a count: Test ×3).
- **The 3D snapshot measures the model only** (floor, sky, ground and fog are hidden while pixels are read).

- **Review loops are measured trials, never blind rounds.** 3D: only actionable faults (errors, broken geometry or motion) go to the
  builder, catalogue models are never rebuilt, and a candidate is re-tested in a hidden frame and shown only if it is strictly better and
  not destructive (`destructiveChange`: a part shrunk below half, parts gone, the parts' total size below 60%, unless the user asked).
  The server's look loop refuses destructive critic patches. 2D: a round that does not help ends the loop; an ERROR (a script that throws,
  a blank render) keeps the repairs coming past the configured rounds, up to `MAX_REPAIR_ROUNDS` (12).
- **Camera constraint by default.** While a story plays an animation, the camera binds to the step's `focus` (else what moves, else the
  model), travels with it and frames it; a new focus is eased to. Prompts storyboard first (parts, shots, real-world timing, a 2D parts
  overview before the 3D).
- **Layout checks in the browser tester:** `layout-gap` (content spread out with large empty gaps) and `uneven-columns`, with fixes.
- **UI kit:** `nx-head` (icon tile, title, optional subtitle), `nx-info` (detail behind an info button), styled `select.nx-input`; the
  design system (structure, hierarchy, colour meaning, UX psychology) and a Lucide-only icon rule are part of the prompt; the core icon set
  grows to 415 everyday icons.

### Added

- **2D review loop.** `visualReview` inspects each 2D visual in a hidden frame, lets a vision model edit it by line over several turns, and
  keeps a version only when it measures no worse, keeps content and figures, and wins a blind comparison. New exports: `inspectHtml`,
  `runPolishLoop`, `scoreInspection`, `lostContent`, `changedFacts`, `autoFixCss` (client) and `polishOnce`, `judgePair` (server).
- UI kit: `nx-fields`, `nx-field`, `nx-value`, `nx-segment`, `nx-switch`, `nx-stats`, `nx-kv`, `nx-list`, `nx-meter`, `nx-track` and badge tones.
- Line-based edits in `applyHtmlEdits` and a `debug-dump` review rule.
- `normalizeScene3DReport` and `SceneRepair`: every change the normaliser makes is reported ("lost" goes back to the model once, "fixed" is shown).
- Part `role` (`blade`, `vessel`, `duct`, `enclosure`, `wheel`, `shaft`, `ground`) so tools never guess from names.
- Eight inspect rules: pokes-through, hidden-label, end-on-view, invisible-anchor, self-spinning-copies, far-pivot, motion-conflict, scale-ratio.
- `artifact_replace` carries `edits` / `editKind`; `rebaseEdit` re-applies an edit to a newer copy or reports a conflict (`HtmlArtifact.conflict`).
- `readTextLimited`, `withIconSets`, `withEvidence`, `StageResult.trust`, `PipelineOutcome.evidence`, `listPlugins` / `unregisterPlugin` on the server entry.

### Changed

- Research and agent output are fenced in the user turn as evidence, never added to the system prompt.
- Plugins passed per request apply to that request only (no process-wide registration).

### Fixed

- A spinning part copied by `radial` / `ring` (fan or propeller blades) spun about its own middle, smearing the fan into a "flower".
  Copies whose spin is about the pattern axis now turn together about the pattern centre (`"self"` spins and explicit pivots are kept).
- A thin `shell` of a cylinder or cone (casing, nacelle, duct, nozzle) was a capped SDF that hid everything inside; it is now an exact open `lathe` tube.
  Vessels (glass, cup, jar, tank) keep their floor; thick shells stay SDF.
- Blades written lying along the circle of a `radial` pattern overlapped into a ring; blade-like parts now radiate from the hub.
- A long machine whose default view looked down its long axis (a jet engine seen end-on) now opens at iso; `view: "end"` keeps end-on.
- An opaque part enclosing two or more labelled parts is drawn as light glass so they can be seen; `seeThrough: false` opts out, recipes are exempt.
- A reviewer reply holding its edits in a ```json fence (or `{"edits": [...]}`) was treated as a full rewrite and replaced the visual with
  JSON. Edits are now recognised in every wrapping (`extractEdits`) and a rewrite that is not markup is refused (`isPlausibleRewrite`).
- `NX.story` / `NX.player` `render(step, index)`: a step object now also behaves like its index (`steps[step]`, `step + 1`), so models
  that treat the first argument as the index stay in sync; callback errors are reported (console and page error) instead of swallowed.
- The fullscreen view opens on the host's surface (no white page) and a lone 3D scene fills the window and follows resizes.

## [0.2.0-beta.0]

The biggest release so far. The package stops being "an artifact streamer" and becomes a
complete generative-UI engine: every answer is Markdown with animated visuals, typeset
formulas and real-time 3D woven in, staged by a deterministic director. You write two ends
(a route and a chat surface); the middle is built in and replaceable.

### Added

- **Flow mode (the new default).** One message carries prose; every `<netra-ui>` block becomes
  its own visual, announced in stream order so text and visuals interleave exactly as the model
  wrote them (`message.parts`). Cut-off or malformed blocks are reconciled, unresolvable ones
  dropped, a stream error keeps what arrived, runaway answers are capped (24 visuals).
  Legacy modes (`markdown`, `artifact`, `generative_ui`) still work.
- **The director (decision graph).** A deterministic, microsecond rule graph decides per answer
  which of 11 features are on: visual, motion, narrated playback, charts, scenes, icons,
  components, interaction, follow-ups, research, 3D. Vetoes beat features; user refusals ("no
  animations", "text only", "no 3D") stick across the conversation but yield to an explicit new
  request; host `preferences` always win. Every plan carries a `trace` of the rules that fired.
  Features the director did not enable are not described to the model (shorter, faster
  prompts). Reads 12 languages. See `docs/DECISION-GRAPH.md`.
- **Real-time 3D from text, without the model writing Three.js.** A JSON scene spec is rendered
  with Three.js r187 on WebGPU (automatic WebGL2 fallback) on a transparent background.
  20 assets (rocket, planet, solar system, atom, gear train, DNA, system-design diagrams,
  propeller, train, Falcon 9, mitochondria, neuron, brain, surface plots, spline curves, ML
  scatter clouds, loss landscapes, neural networks, projectile motion, pendulum), or build any
  object from 12 primitives. Gestures: rotate, Ctrl/Cmd+wheel / pinch zoom, Shift+drag pan,
  double-click reset, Explode, Reset; plain scrolling is never hijacked. Callout labels with
  leader lines that never clip or overlap. See `docs/three.md`.
- **Operator stack (Blender-style, exact).** Describe one blade, one wheel, one engine, then
  `radial`, `ring`, `array`, `mirror`, `grid`, `set`, `delete`, `add`. Quaternion maths, pivots
  that follow the copies, at most 80 parts. A propeller is one blade and a `radial`.
- **Math and physics layer.** Safe formula evaluator (no `eval`), seeded noise and Gaussian
  randomness, Catmull-Rom splines, numerical gradient descent, RK4 pendulum, ideal projectile.
  Sliders bound to formula variables: learners change a value and watch the picture change.
- **Physically based materials, as data.** 25 presets (chrome, steel, gold, copper, plastic,
  rubber, ceramic, wood, water, glass, ice...), your own defined in JSON, six pre-made TSL
  shaders (fresnel glow, atmosphere, hologram, heat gradient, flame, living membrane),
  studio environment lighting, shared geometries and materials, adaptive polygon counts.
- **Narrated playback.** A Reel-style player: top-right play button, segmented timeline, the
  caption highlighted word by word, a camera that flies to each part while the rest fades.
  Works for DOM visuals (`NX.story`) and 3D scenes (steps with `focus`, `explode`, `formula`,
  `show`/`hide`, `vars`, absolute `camera`).
- **Live quizzes with deterministic grading.** `use="quiz"`: multiple choice, select-all,
  true/false, short and numeric answers (typo-tolerant, tolerance-aware), and subjective
  questions scored against a key-ideas rubric (synonyms, stemming, weights, length floor).
  Instant feedback with explanations, a running score, a per-question review, retry, and an
  "explain what I missed" action that asks the assistant. The director enables it when the user
  asks to be quizzed or tested (12 languages). Exports `normalizeQuiz`, `gradeQuestion`-style
  grading in the runtime, `QUIZ_RUNTIME_SOURCE`.
- **Math in prose.** The flow prompt teaches `$$...$$` in Markdown; KaTeX renders it in hosts
  that add `remark-math` + `rehype-katex` (the demo app does).
- **Formulas.** KaTeX (pinned, trusted CDN; LaTeX source stays readable without scripts),
  `formula` and `derivation` components, and a formula overlay in 3D scenes that changes per step.
- **17 built-in components** rendered deterministically from JSON by NTL, a small safe template
  language: `stat-grid`, `feature-cards`, `steps`, `timeline`, `compare`, `callout`, `chips`,
  `kv-list`, `progress-bars`, `hero`, `table`, `pipeline`, `story`, `formula`, `derivation`,
  `quiz`, `scene3d`. Design once with `<netra-template>`, reuse with data; host `data` is described to
  the model by shape only. `instantiate()` / `rerender()` on the client copy and update visuals
  with no model call.
- **NX motion runtime.** Players, array visualiser, line / bar / donut / race charts, odometer,
  typewriter, tween, declarative actions (tabs, toggle, copy, ask, emit), 8 animation scenes
  (a sun that rises, aurora, night...). Honors reduced motion; pauses in hidden tabs.
- **Lucide icons as a mapping layer.** `[lucide:name]` renders that icon; a ~280-icon core ships
  by default, all 2,089 via `netra-engine/icons`. Unknown or misspelt names are **predicted**
  (aliases, word order, stemming, tags, typo distance) and never render blank.
- **The middle you never write.** Research stage (search, rank, sourced brief), agent swarm
  (manager, dependency waves, isolated failures; `researcher`, `modeler`), keyless
  `wikipediaSearch()`, `stage` stream events, and `pipeline` to replace it all.
- **`createArtifactRoute`.** One-liner server handler: validates, whitelists client fields,
  streams, forwards abort.
- **Extensibility.** `definePlugin` (prompt, CSS, templates, icon sets), `planner`,
  `instructions`, `preferences`, `registerEngineExtension`, `configureThree`.
- **Prompt library.** 60 prefilled prompts across 12 personas (`PROMPT_LIBRARY`, `promptsFor`,
  `suggestPrompts`, `buildPrefill`).
- **Agent skills and docs.** `docs/INTEGRATION_PROMPT.md` (one prompt that wires the package into
  any project), skills `netra-engine` and `text2three`, architecture, decision-graph and 3D docs.
- **Client.** `ArtifactBoundary` (a failed visual never breaks the chat), `onAction` for
  interactions inside visuals, `plan`, `stages`, `templates` from `useArtifactStream`.
- **Live 3D, like watching a modeller work.** A scene built from parts starts as an empty stage (a faint grid) and fills in as the model writes it: parts grow in parent first, modifiers and mesh edits apply as their own steps, booleans consume their operands live, radial/mirror ops spawn their copies, and a layers panel shows each part's stack (`sphere › shell 0.08 › − cut`). The camera follows. When the stream ends the finished scene crossfades in (no reload, no flicker). Edits stream the same way over the scene already on screen. New event `scene_build`; `StreamingSceneParser`, `diffParts`, `stackOf`. See `docs/three.md`.
- **Hierarchical generation.** `parent` makes `pos`/`rot` local to the parent; ops copy whole subtrees; Explode opens the model layer by layer, spherically (root, layer, child layer).
- **Mesh editing.** Loop cuts, edge-selective bevel (chamfer or rounded, with corner patches), Catmull-Clark with creases, extrude, inset, on boxes and cylinders; faces carry names (`top`, `bevel:front|top`) that survive every edit, so "the top-front edge" is addressable. `edit.add|update|remove` patches.
- **3D self-check.** The probe renders each scene from four sides and reports blank, cropped, tiny, flat or failed scenes, with screenshots; `runReviewLoop` is the testable v1-v2-v3 loop.
- **Fixes.** Narrated 3D shows the whole model at rest (before play and after the last step); generative UI uses the host font; hover actions removed from generative UI (3D keeps one expand button).
- **Modelling kernel.** Any shape from data: signed-distance solids meshed with Surface Nets (watertight, smooth, volumes verified against the maths). Modifiers (round, shell/hollow, taper/point, twist, bend, displace, mirror, repeat, polar, offset), boolean ops across parts (union, subtract, intersect, and smooth/blob versions), free-form `sdf` graphs. Toon look by default (banded light, dark outline, coloured on highlight); `look: "realistic"` for PBR.
- **Scene CRUD.** The agent can create, read, update and delete: `applyScenePatch` (add, duplicate, update, delete, modifier.*, op.*, scene, params), `describeScene`, the authoring graph (`spec.graph`), `<netra-ui use="scene3d" edit="ID">` patches that update a visual in place, a corrective loop for failed patches and for geometry that came out empty (`inspectScene`: volume, watertight, pieces, holes), `SceneDocument` (revisions, conflict detection, atomic transactions, undo/redo) and `SCENE_TOOL_SCHEMAS` for agent frameworks. See `docs/three.md`.
- **Self-check in a browser.** After an answer, each custom visual is rendered in a hidden sandboxed frame, probed (script errors, overflow, tiny or low-contrast text, dead controls, nothing moving), rewritten by the model and re-checked: v1, v2, v3, keeping the best (`visualReview`, `createReviewResponse`).
- **Motion control.** One slider (0.25x to 2x) and reduced motion for every animation, 3D scene and game: a virtual clock plus CSS playback rate in each frame (`MotionControl`, `useMotionSettings`).
- **New 3D assets.** Human heart (four chambers, vessels, coronaries, beating) and a head-on car collision (conservation of momentum, restitution, crumple, sparks, live energy readout).
- **Flat design system.** Package styles, charts, presets (new default `neutral`) and the demo app are quiet and flat (ChatGPT/Claude style): solid surfaces, hairline borders, one warm accent; gradients only as light effects.
- **Review harness.** Every visual is checked after it is written (11 rules: empty, leaked Markdown, placeholders, script syntax, sandbox-blocked APIs, missing ids, dead controls, form reload, no interaction, no motion, wrong medium). Fixable problems are fixed deterministically or by a model rewrite that is accepted only if it scores strictly better; broken visuals are deleted. New stream events `artifact_replace`, `artifact_remove`, `review`; `useArtifactStream().review`; `review` option; the same rules are the SELF-CHECK in the generation prompt. See `docs/REVIEW.md`.
- **Intent: one medium, always animated and interactive.** The director now picks `text | ui | chart | quiz | 3d`, reports `confidence`, makes every visual interactive by default, and, with `smartIntent` (default), asks a model for a second opinion only when the rules are unsure. Refusals and preferences still win.
- **3D loads fast.** Landing-page 3D is mounted when it is about to be seen and warmed while idle; Three.js files are preloaded in parallel (`modulepreload`); TSL (about 1 MB) loads only for scenes that use shaders; the environment map loads after the first frame; phones and WebKit use WebGL2 directly (no WebGPU adapter stall), WebGPU gets a deadline with automatic fallback; a loading state and a retry button replace a blank box.
- **3D that never "rejects".** Mirrored parts were being flattened to nothing (the engine clamped negative scale to 0.01, so every `mirror` copy was invisible: one arm, one wing, one rail). Fixed, with a test. Six new everyday assets (car, house, tree, chair, robot, airplane) built from parts and operators, rounded box edges by default (`bevel`), a camera fit that projects every bounding-box corner so nothing is cropped at any aspect, noise displacement that no longer cracks at seams, and a prompt that says how to build well (silhouette plus details, the right primitive, real proportions, materials, symmetry by operators). An unusable scene no longer vanishes: it falls back to the closest asset for the block title or the user's request, and says so plainly when there is none. Asset prediction no longer matches one-letter words.
- **Game leak.** Text a model writes after `</html>` (a fence, "Gameplay" notes, tips) no longer ends up inside the artifact, live or final.
- **Primitives fixed.** The pendulum rod now connects pivot to bob (a sign error), the planet is a procedural world (noise land, oceans, ice caps, drifting clouds), mitochondria cristae and brain hemispheres were rebuilt, and 3D assets can declare `bounds` so the camera frames the whole motion.
- **Layout safety.** A string guard (no `position: fixed`, `vh`/`vw`, over-wide fixed widths)
  plus a measuring guard in the iframe; `nx-stage`, `nx-circle`, z-index tokens, a 4-64 spacing
  scale and alignment utilities make clipping and overlap structurally hard.

### Changed

- Default mode is `flow`; the package version line moves to `0.2.x` (published under `next`).
- `ArtifactMode` gains `"flow"`; `ChatMessage` gains `parts`; stream events gain `plan`, `stage`,
  `template_define`; `artifact_start` may carry `template` and `data`.
- The classifier is no longer needed for the default path.

### Security

- CSS `url(javascript:...)`, `-moz-binding` and `behavior:` are stripped.
- `action` / `formaction` are stripped from forms: a generated form can never submit anywhere.
- 3D documents run under a default-deny CSP that allows only version-pinned ESM CDNs.
- A model cannot redefine a built-in or host component; scene specs, LaTeX, icon names and search
  results are validated, clamped and quoted as data. 20 XSS payloads x every component x every
  sanitizer option set are tested.

### Quality

- 2,300+ node tests (about 3 s): a 1,900-case generated matrix, seeded fuzzers (parser under every
  chunking, template language, formula evaluator vs JS `Math`, 3D normalizer idempotence, icon
  prediction, sanitizer), adversarial model behaviour (truncation at every offset, malformed JSON,
  nested/stray tags, prompt injection, hanging/junk/huge search tools, upstream failure, abort),
  algebraic properties of the operator stack, performance budgets.
- 127 real-Chrome checks (`npm run test:browser`): every asset draws pixels on a transparent canvas,
  gesture contracts, narration, callouts, KaTeX, layout repair.
- Fuzzing found and fixed: a CSS `url(javascript:)` sanitizer gap, a layout-guard idempotence bug,
  object-valued ids colliding in 3D specs, non-canonical spec serialisation.

## [0.1.0-alpha.16]

### Added

- **Style presets.** `STYLE_PRESETS` (`aurora`, `midnight`, `paper`, `graphite`,
  `terminal`, `sunrise`, `luxe`, `brutal`) bundle a creative brief and concrete
  theme tokens. Pick one with the new `stylePreset` option on
  `createArtifactStreamResponse`; explicit `styleProfile` / `theme` fields still
  win. An explicit preset styles standalone artifacts too. Helpers:
  `getStylePreset`, `listStylePresets`, `resolveStyle`, `defineStylePreset`.
  Exported from the root, `netra-engine/client` and the new
  `netra-engine/styles` subpath.
- **UI-kit primitives (opt-in).** A zero-specificity, token-driven `nx-*` kit
  (`nx-card`, `nx-grid`, `nx-btn`, `nx-table`, …) is injected into the preview
  iframe whenever an artifact uses one of its classes, and `primitives: true`
  adds a prompt rule (and makes the styling rules defer to the kit) so a model
  can write less CSS. Off by default: in live runs against DeepSeek V4.1 Flash
  the model did not adopt the kit even with the prompt aligned, so measure it
  with your model before relying on it.
- **Real request errors.** A non-2xx response now throws
  `ArtifactRequestError` (`status`, `serverCode`, `retryAfterSec`, `resetAt`,
  `retryable`) carrying the server's own message, instead of "Request failed
  with status N". `useArtifactStream` also returns `retry()`, which rewinds to
  just before the failed turn and resends it so history never double-counts.

### Changed

- **Adaptive snapshot cadence.** `snapshotIntervalMs` now defaults to `"auto"`.
  Each snapshot sanitizes the whole document, so one per token was quadratic.
  The cadence scales from 250ms to 1.5s with document size (capping snapshot
  traffic near 20KB/s; a live 20KB artifact sent ~4.5MB of snapshots before),
  the first snapshot is immediate, and a trailing snapshot guarantees a pause in the model output never leaves the preview
  stale. A synthetic 158KB burst dropped from ~1.9s to ~0.1s of CPU. Pass `0` to
  keep the old every-delta behaviour.

## [0.1.0-alpha.15]

### Added

- **Starter prompt templates.** `STARTER_PROMPTS` (exported from
  `netra-engine/client`) ships 8 prebuilt templates — each a short show
  `label` plus a rich `prompt` actually sent to the model — covering an HTML
  artifact, markdown answer, three.js game, generative-UI-from-JSON, image-rich
  page, YouTube video page, pricing page, and sign-up form. `ArtifactChat`
  renders them as chips below the composer; each carries per-request `body`
  overrides (`mode`/`game`/`allowVideoEmbeds`/…) now merged by `sendMessage`'s
  new second argument. Pass `starterPrompts={[]}` to hide them.
- **Single-file three.js games.** New `allowModuleImports` sanitize/preview flag
  keeps a `<script type="importmap">` whose targets resolve to a trusted,
  version-pinned ESM CDN (`esm.sh`, `cdn.jsdelivr.net`, `unpkg.com`,
  `cdn.skypack.dev`), so a self-contained game can `import … from "three"` with
  no build step. The game frame runs in the isolated `allow-scripts` sandbox
  (no `allow-same-origin`) with a defense-in-depth CSP pinning script/connect to
  those CDNs. New `game` server option switches the HTML prompt to a dedicated
  three.js game builder (pinned import map + module + fixed-timestep loop) and
  implies `allowModuleImports`. New `threejs-games` agent skill + single-file
  setup guidance in `threejs-fundamentals`.

### Changed

- Trusted YouTube embeds and inline JavaScript are now explicit opt-ins. The
  script-capable iframe sandbox omits `allow-same-origin`, and an internal
  postMessage resize bridge keeps isolated video/script previews auto-sized.
- HTML-artifact prompt reworked to a **hybrid styling model**: one small shared
  `<style>` design system (box-sizing reset + fluid `clamp()` type/space scale +
  element defaults + `.wrap/.stack/.grid/.row/.card/.scroll-x` utility classes)
  plus inline `style=""` for per-element specifics, with an optional 1–2 `@media`
  breakpoints as a third tier. Cuts repeated inline markup and yields
  compact-on-mobile, comfortable-on-desktop layouts. (`<style>` was always
  sanitizer-allowed; the prompt previously forbade it for streaming reasons.)
- Camouflage/seamless rendering now **preserves inner card surfaces**: only
  `html`/`body` are forced transparent so the page blends into the host, while
  data cards keep their own backgrounds, gradients, text, and border colours
  (previously every block element was force-transparented, flattening the UI).
  The seamless prompt now requires visible card surfaces.

### Fixed

- Artifacts that pinned the root to the viewport (`height:100%`,
  `min-height:100vh`) collapsed to ~0 height in the auto-sizing iframe and
  rendered blank. `SEAMLESS_BASE` and the camouflage pass now force
  `html,body{height:auto;min-height:0}`, and the prompt forbids viewport-relative
  root heights (the artifact is auto-sized to content).
- `position:sticky`/`position:fixed` ghosting over scrolled content, and CSS
  leaking as visible text when a data-URI `<svg>` (or backslash-escaped quotes)
  was placed inside a `style` attribute — both now hard rules in the prompt and
  the `html-practices` skill.
- Camouflage CSS normalizer is now brace-aware: nested `@media`/`@supports`/
  `@container` blocks are preserved and their inner rules normalized, instead of
  being mangled by a flat regex.
- Theme-aware custom scrollbars are injected into the artifact iframe (tinted
  from `--foreground`/`--fg`), so inner scroll containers match the palette.

## [0.1.0] - 2026-05-29

### Added

- Initial experimental release.
- `createArtifactStreamResponse()` server helper — auto-classifies a request as
  `markdown` or `html_artifact`, then streams an SSE response over the
  `ArtifactStreamEvent` protocol.
- Vercel AI SDK integration via `streamText` / `generateText` (no RSC, no `streamUI`).
- Mode classifier with model-based classification and a heuristic rule fallback.
- `<assistant_message>` / `<html_artifact>` envelope parser with fail-open behavior.
- Static-only HTML sanitizer (strips `<script>`, event handlers, `javascript:`
  URLs, external CSS/JS; preserves inline styles, `<style>`, SVG, and forms).
- `useArtifactStream()` React hook plus `ArtifactChat`, `ArtifactMessage`,
  `MarkdownMessage` components.
- Seamless sandboxed iframe rendering: `HtmlArtifactCard`, `HtmlArtifactPreview`,
  `HtmlArtifactModal`, `HtmlArtifactToolbar`, `HtmlArtifactCodeView`.
- Snapshot buffering that keeps the last valid snapshot while partial HTML streams.
- In-memory circuit breaker that falls back to markdown after repeated failures.
- Dual ESM + CJS builds with subpath exports.
