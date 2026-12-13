import { DIAGRAM_ASK, diagramKindsAsked } from "../diagram/mermaid.js";
import type { PipelineStage } from "./types.js";

/**
 * Deterministic and instant: when the question asks for a named kind of diagram (UML class, sequence, ER, flowchart, state, gantt...),
 * the writer is told to draw each one with the diagram engine instead of approximating it with cards or hand-drawn boxes. Measured:
 * without it the writer drew class "cards" and only described the sequence diagram in prose.
 */
export function createDiagramStage(): PipelineStage {
  return {
    id: "diagram",
    label: "Choosing the diagram",
    when: (ctx) => ctx.plan.visual !== "none" && DIAGRAM_ASK.test(ctx.query),
    run(ctx) {
      const kinds = diagramKindsAsked(ctx.query);
      return {
        trust: "instructions",
        detail: kinds.join(", "),
        context: `DIAGRAM REQUEST: the reader asked for ${kinds.join(" and ")}. Draw EACH one as Mermaid in <pre class="nx-diagram" data-title="...">, every diagram in its own <netra-ui title="..."> block (classDiagram, sequenceDiagram, erDiagram, flowchart TD, stateDiagram-v2, gantt, mindmap, journey, gitGraph, C4Context, architecture-beta as fits). Never imitate a diagram with cards, tiles or hand-drawn boxes, and never describe a diagram without drawing it. Keep each to 4-14 nodes with real names; prose explains it after.`,
      };
    },
  };
}
