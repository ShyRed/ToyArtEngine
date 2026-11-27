/**
 * @toyart/render: turns ECS Component data into pixels with the three.js WebGPURenderer (automatic
 * WebGL2 fallback).
 *
 * This module is three-free: Components, types, pure helpers and the Plugin factory. three.js is
 * only loaded through a dynamic import when a browser Game starts, so headless Games and the static
 * import graph of `@toyart/engine` never contain it.
 *
 * The binding API contract is docs/architecture/m01-runtime-api.md §7.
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
export type { RenderPlugin, RenderPluginOptions } from "./src/render_plugin.ts";
export { createRenderPlugin } from "./src/render_plugin.ts";
/** The render error catalog (TAE2xxx), for sibling engine packages and tools. */
export { renderErrors } from "./src/render_errors.ts";
export { renderInfo } from "./src/package_info.ts";
