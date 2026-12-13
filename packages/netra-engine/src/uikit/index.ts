/**
 * Netra UI: a component catalogue for generative UI. A model writes a small JSON tree; the renderer turns it into themed, responsive,
 * accessible HTML; the runtime makes it interactive. See docs/ui.md.
 */
export { defineUiBinding, type UiBindings, type UiBinding } from "./bindings.js";
export { UI_COMPONENTS, resolveUiType, buildUiCatalogPrompt, type UiComponentDoc } from "./catalog.js";
export { normalizeUi, renderUi, parseFlowEdges, type UiNode, type FlowEdge, type RenderUiOptions, type NormalizeUiOptions } from "./render.js";
export { defineUiComponent, createUiCatalog, normalizeUiDelta, applyUiDelta, applyUiDeltas, parseUiDeltaLine, UiDeltaStream, type CustomUiComponentDef, type UiCatalog, type UiDelta, type NormalizedUiDelta, type DeltaApplyOptions, type UiDeltaStreamState } from "./delta.js";
export { UI_SIGNATURES, UI_SIGNATURE_SET, signatureSet, buildSignaturePrompt, checkUiTuples, parseUiTuples, extractUiJson, tupleToNode, type Signature, type ArgSpec, type ArgType, type SignatureSet, type SignatureIssue, type SignatureIssueClass, type CheckedTree } from "./signature.js";
export { UI_LAYOUTS, resolveUiLayout, expandUiLayout, buildUiLayoutPrompt, type UiLayoutDoc } from "./layouts.js";
export { themeVars, themeCss, NETRA_THEMES } from "./theme.js";
export { ensureUiKit, mountUi, type MountUiOptions, type UiAction } from "./mount.js";
export { normalizeChart, renderChart, type ChartSpec, type ChartKind } from "./charts.js";
export { UIKIT_CSS } from "./css.js";
export { UIKIT_RUNTIME } from "./runtime.js";
import { UIKIT_CSS } from "./css.js";
import { UIKIT_RUNTIME } from "./runtime.js";

/** True when the HTML contains a Netra UI component. */
export function usesUiKit(html: string): boolean {
  return /class\s*=\s*["'][^"']*\bnxk\b/.test(html);
}

/** The kit's styles, plus its runtime when scripts are allowed (without scripts every component still reads correctly). */
export function buildUiKitHead(allowScripts: boolean): string {
  return `<style data-nxk-css>${UIKIT_CSS}</style>${allowScripts ? `<script data-nxk-runtime>${UIKIT_RUNTIME}</script>` : ""}`;
}

export { UI_BRANCHES, UI_BRANCH_IDS, UI_EXAMPLES, UI_RECIPES, uiLs, uiRead, uiSearch, searchUiCatalog, pickUiBranches, buildUiTreePrompt, buildUiOnlyPrompt, uiCatalogTools, callUiCatalogTool, type UiBranch, type UiRecipe } from "./tree.js";
export { nxkCalc, nxkFormat } from "./calc.js";
export { highlightCode, codeFamily } from "./highlight.js";
export { qrMatrix, qrSvg } from "./qr.js";
