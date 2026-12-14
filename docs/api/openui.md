---
title: netra-engine/openui
description: The lesson catalogue, the reader and the React view.
---
| Export | What it does |
|---|---|
| `createOpenUICatalogue({ enabled, extensions })` | Returns `prompt`, `reader()` and `resolve()` |
| `createNetraOpenUI()` | A reader for the full catalogue |
| `NETRA_OPENUI_PROMPT` | The full prompt |
| `netraPromptFor(sections)` | The prompt with only the sections you pass (`scene3d`, `series`, `diagram`, `meshEdits`); full prompt by default |
| `sceneForBlock(block)` | The 3D scene for `Assembly`, `Gears` or `Model` |
| `createAssemblyPreview()` | Partial scenes while an `Assembly` streams |
| `writeOpenUIRun(options)` | Copy a model stream into your storage |

`netra-engine/openui/react` exports `LessonView`, `LessonBlock` and `OPENUI_CSS`. `netra-engine/openui/queue` exports `openUIQueue` and `OPENUI_RUN_SCHEMA`.

## All exports

<!-- exports:openui -->
