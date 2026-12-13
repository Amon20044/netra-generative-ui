# The decision graph

The director evaluates these rules, in ascending priority, over the signals read from the message, the conversation and your settings. Later rules override earlier ones; rules at priority 90 and above are **vetoes** and always run last, so a refusal can never be argued away by a feature rule. The trace of fired rule ids ships with every plan (`plan.trace`).

## Rules

| Priority | Rule | Why |
|---|---|---|
| 10 | `substantive` | A real question deserves at least a picture in the answer. |
| 20 | `sequence-topic` | Algorithms, processes and maths unfold over time: show them moving, step by step. |
| 20 | `data-topic` | Numbers are clearest as an animated chart. |
| 20 | `structured-topic` | Comparisons, how-tos and timelines are repeated shapes: use components. |
| 20 | `host-data` | Host JSON or templates exist: render them deterministically instead of re-typing data. |
| 20 | `ui-request` | The user asked for an interface. |
| 25 | `atmosphere` | The request is about mood, a hero or a landing: allow a scene background. |
| 25 | `interactive-request` | Quizzes, tabs and calculators need interaction. |
| 28 | `three-d-topic` | A physical object, mechanism, place or system teaches better in 3D than as a flat picture. |
| 30 | `explicit-animation` | The user asked for an animation or demo. |
| 32 | `research` | A question about how something real works is answered from a live web brief, not from memory. |
| 35 | `narrated-explanation` | "Explain / walk me through" on a sequential topic earns the narrated, playable walkthrough. |
| 40 | `follow-ups` | Substantive answers end with specific next questions. |
| 50 | `quick` | The user wants it short: no walkthrough, no scene, no follow-ups, one visual at most. |
| 52 | `pref-3d-on` | Host preference: use a 3D scene whenever the topic is physical. |
| 55 | `long-conversation` | Deep into a chat the user wants substance, not ceremony. |
| 90 | `veto-motion` | The user (or host) turned animation off: nothing moves, nothing plays. |
| 90 | `veto-research` | The user (or host) does not want web lookups. |
| 90 | `veto-3d` | The user (or host) does not want 3D scenes. |
| 91 | `veto-narrate` | The user (or host) does not want playback walkthroughs. |
| 92 | `veto-follow-ups` | No follow-up suggestions. |
| 93 | `pref-animation-on` | Host preference: animate whatever can be animated. |
| 94 | `pref-narrate-on` | Host preference: narrate every explanation that has steps. |
| 100 | `veto-plain` | Greeting, empty message, "text only" or a host that wants no visuals: plain Markdown. |

## Features the rules switch

| Feature | Meaning |
|---|---|
| `visual` | `none` (plain Markdown), `static`, `animated` |
| `motion` | `none`, `subtle` (entrances), `step-through` (player) |
| `narrate` | Reel-style playback: play button, timeline, word highlight, focus camera |
| `charts` | `NX.line / barChart / donut / race / odometer` |
| `scenes` | `nx-sunrise`, `nx-aurora`, … backgrounds |
| `icons` | The Lucide catalogue |
| `components` | Built-in and designed-once components |
| `interactive` | Tabs, toggles, copy, ask |
| `followUps` | Clickable follow-up chips |
| `research` | A web research brief is added to the prompt (needs `search`) |
| `scene3d` | Real-time 3D scenes |

## Sticky refusals, changing minds

A refusal ("no animations", "text only", "no 3D") stays in force for the rest of the conversation. An explicit new request in the current message ("animate it now", "show me a diagram") overrides an older refusal. A refusal in the current message always wins.

## Preferences

`preferences: { animation, narrate, scene3d, research, followUps, visuals }` each take `"auto" | "on" | "off"`. `off` is a veto; `on` leans in but never overrides a refusal from the user.

## Flowchart

```mermaid
flowchart TD
  Q[message + history + host config] --> S[signals]
  S --> substantive["substantive"]
  substantive --> F_substantive["visual=static, motion=subtle, icons=true"]
  S --> sequence_topic["sequence-topic"]
  sequence_topic --> F_sequence_topic["visual=animated, motion=step-through"]
  S --> data_topic["data-topic"]
  data_topic --> F_data_topic["visual=animated, motion=subtle, charts=true"]
  S --> structured_topic["structured-topic"]
  structured_topic --> F_structured_topic["components=true"]
  S --> host_data["host-data"]
  host_data --> F_host_data["components=true"]
  S --> ui_request["ui-request"]
  ui_request --> F_ui_request["visual=static, motion=subtle, components=true, scenes=true"]
  S --> atmosphere["atmosphere"]
  atmosphere --> F_atmosphere["scenes=true"]
  S --> interactive_request["interactive-request"]
  interactive_request --> F_interactive_request["interactive=true"]
  S --> three_d_topic["three-d-topic"]
  three_d_topic --> F_three_d_topic["adjusts features"]
  S --> explicit_animation["explicit-animation"]
  explicit_animation --> F_explicit_animation["adjusts features"]
  S --> research["research"]
  research --> F_research["research=true"]
  S --> narrated_explanation["narrated-explanation"]
  narrated_explanation --> F_narrated_explanation["narrate=true, visual=animated, motion=step-through"]
  S --> follow_ups["follow-ups"]
  follow_ups --> F_follow_ups["followUps=true"]
  S --> quick["quick"]
  quick --> F_quick["narrate=false, scenes=false, followUps=false, motion=subtle"]
  S --> pref_3d_on["pref-3d-on"]
  pref_3d_on --> F_pref_3d_on["scene3d=true"]
  S --> long_conversation["long-conversation"]
  long_conversation --> F_long_conversation["narrate=false, scenes=false"]
  S --> veto_motion["VETO veto-motion"]
  veto_motion --> F_veto_motion["adjusts features"]
  S --> veto_research["VETO veto-research"]
  veto_research --> F_veto_research["research=false"]
  S --> veto_3d["VETO veto-3d"]
  veto_3d --> F_veto_3d["scene3d=false"]
  S --> veto_narrate["VETO veto-narrate"]
  veto_narrate --> F_veto_narrate["narrate=false"]
  S --> veto_follow_ups["VETO veto-follow-ups"]
  veto_follow_ups --> F_veto_follow_ups["followUps=false"]
  S --> pref_animation_on["VETO pref-animation-on"]
  pref_animation_on --> F_pref_animation_on["adjusts features"]
  S --> pref_narrate_on["VETO pref-narrate-on"]
  pref_narrate_on --> F_pref_narrate_on["narrate=true, motion=step-through, visual=animated"]
  S --> veto_plain["VETO veto-plain"]
  veto_plain --> F_veto_plain["visual=none, motion=none, narrate=false, charts=false, research=false, scene3d=false, scenes=false, icons=false, components=false, interactive=false, followUps=false"]
```
