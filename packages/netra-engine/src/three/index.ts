export * from "./spec.js";
export type { SceneRepair } from "./repairs.js";
export { uses3D, build3dHead, registerEngineExtension } from "./inject.js";
export { THREE_CSS } from "./css.js";
export { THREE_ENGINE_SOURCE } from "./engine.generated.js";
export { applyOps, eulerToQuat, qMul, axisAngleQuat, rotateVec, MAX_PARTS, type OpContext } from "./ops.js";
export { RECIPES, recipeParts, type Recipe } from "./recipes.js";
export { extractScenes, sceneEditingContext, type KnownScene } from "./sceneContext.js";
export { applyScenePatch, describeScene, sceneGraph, destructiveChange, SCENE_TOOL_SCHEMAS, type ScenePatch, type PatchReport, type PatchResult } from "./patch.js";
export { partToSdf, partShape, applyModifiers } from "./sdfParts.js";
export { compileSdf, meshSdf, sanitizeSdf, sdfBounds, SDF_LIMITS } from "./sdf.generated.js";
export { SceneDocument, type TransactionOptions, type TransactionResult } from "./document.js";
export { inspectScene, verifyScene, type SceneInspection, type PartInspection, type InspectIssue, type Expectation } from "./inspect.js";
export { buildMesh, meshToArrays, sanitizeEdits, selectEdges, selectFaces, boxMesh, cylinderMesh, bevel, subdivide, loopCut, extrude, MESH_LIMITS } from "./meshkit.generated.js";
export { StreamingSceneParser, StreamingPatchParser, type StreamedScene } from "./streamParts.js";
export { stackOf, diffParts, stagesOfPart, normalizeLive } from "./liveDiff.js";
export { measureScene } from "./patch.js";
export { measureParts, anchorPoint, worldFrames, resolveAttachments, parseRef, parseAxis, mainAxis, halfExtents, localAnchor, qFromTo, ANCHOR_NAMES, type PartMeasure, type AnchorName, type PointRef } from "./anchors.js";
export { textViews, type TextViews } from "./views.js";

export { exportSceneAssembly, type SceneAssembly } from "./assembly.js";
export { wheelset } from "./wheelset.js";
export { applyRig, fixRotors, normalizeRig, orbitFrame, RIG_VERBS, type RigEntry, type RigVerb } from "./rig.js";
export { entityPaths } from "./entities.js";
export { generateShape, type Shape } from "./shapes.js";
export { expects3D } from "./intent.js";

export { resolveDrivers, type MotionDriver, type ResolvedDriver } from "./drivers.js";
