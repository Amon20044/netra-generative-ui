import { THREE_ENGINE_SOURCE } from "./engine.generated.js";
import { THREE_CSS } from "./css.js";
import { threeImportMap, threePreloadLinks } from "./spec.js";

/** True when the HTML contains a 3D scene container. */
export function uses3D(html: string): boolean {
  return html.includes("data-nx3d");
}

let extraEngineJs = "";

/** Append product-specific engine code (e.g. `NX3D.registerAsset(...)`). Runs after the engine, in the same module. */
export function registerEngineExtension(js: string): void {
  if (js && !extraEngineJs.includes(js)) extraEngineJs += `\n${js}`;
}

/** Everything a 3D document needs in `<head>`: styles, import map, the engine module (+ extensions). */
export function build3dHead(options: { tsl?: boolean } = {}): string {
  return `${threePreloadLinks(options)}<style data-nx3d-css>${THREE_CSS}</style><script type="importmap" data-nx3d-map>${threeImportMap()}</script><script type="module" data-nx3d-engine>${THREE_ENGINE_SOURCE}${extraEngineJs}</script>`;
}
