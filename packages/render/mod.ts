/**
 * @toyart/render: turns ECS Component data into pixels with the three.js WebGPURenderer (automatic
 * WebGL2 fallback).
 *
 * This module is three-free: Components, types, pure helpers and the Plugin factory. three.js is
 * only loaded through a dynamic import when a browser Game starts, so headless Games and the static
 * import graph of `@toyart/engine` never contain it.
 *
 * The binding API contract is docs/architecture/m01-runtime-api.md §7, with the M02 camera rigs,
 * shake, blends and the CameraPhysics seam in docs/architecture/m02-runtime-api.md §8.
 *
 * @module
 */

export { Camera, Light, Mesh } from "./src/components.ts";
export type {
  CapturedPixels,
  CaptureOptions,
  Renderer,
  RendererPreference,
  RenderStats,
} from "./src/renderer.ts";
export { encodePng } from "./src/encode_png.ts";
export type { ToonParams } from "./src/materials/toon_params.ts";
export { toonParamsFromStyle, toonSurfaceFromStyle } from "./src/materials/toon_params.ts";
export { threeQuarterPose } from "./src/camera/three_quarter_pose.ts";
export { keyLightDirection, selectNearestLights } from "./src/lighting/light_params.ts";
export { isLayerVisible, LAYER_CULL_DISTANCE } from "./src/culling/layer_culling.ts";
export type { QualityLevel, QualitySettings } from "./src/quality.ts";
export { qualitySettings } from "./src/quality.ts";
export type { CameraRigName } from "./src/camera/rig_defaults.ts";
export { CAMERA_RIG_DEFAULTS } from "./src/camera/rig_defaults.ts";
export type { FollowSettings } from "./src/camera/rig_settings.ts";
export { resolveFollowSettings } from "./src/camera/rig_settings.ts";
export {
  activeCameraYawDeg,
  resolveCameraRig,
  selectActiveCamera,
} from "./src/camera/active_camera.ts";
export type { SideScrollerFraming, SideScrollerInput } from "./src/camera/side_scroller_framing.ts";
export {
  createSideScrollerFraming,
  stepSideScrollerFraming,
} from "./src/camera/side_scroller_framing.ts";
export { avoidCollision, followPose } from "./src/camera/follow_pose.ts";
export { traumaShake, zoomPunchFovScale } from "./src/camera/shake.ts";
export { blendPose } from "./src/camera/blend.ts";
export type { CameraPhysics, RenderPlugin, RenderPluginOptions } from "./src/render_plugin.ts";
export { createRenderPlugin } from "./src/render_plugin.ts";
/** The render error catalog (TAE2xxx), for sibling engine packages and tools. */
export { renderErrors } from "./src/render_errors.ts";
export { renderInfo } from "./src/package_info.ts";
