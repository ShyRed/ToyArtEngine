/**
 * @toyart/render: turns ECS Component data into pixels with the three.js WebGPURenderer (automatic
 * WebGL2 fallback).
 *
 * This module is three-free: Components, types, pure helpers and the Plugin factory. three.js is
 * only loaded through a dynamic import when a browser Game starts, so headless Games and the static
 * import graph of `@toyart/engine` never contain it.
 *
 * The binding API contract is docs/architecture/m01-runtime-api.md §7, with the M02 camera rigs,
 * shake, blends and the CameraPhysics seam in docs/architecture/m02-runtime-api.md §8, and the M03
 * toy uber-material, outlines, post pipeline, Quality Presets, Paper Cutouts, particles and felt
 * tufts in docs/architecture/m03-runtime-api.md §6–§9, and the M04 `model` Component, glTF loaders
 * and skinning in docs/architecture/m04-runtime-api.md §12, and the M08 editor seams (picking, the
 * View Override, the selection outline, editor hide and lock, thumbnails) in
 * docs/architecture/m08-runtime-api.md §6, §8.1, §14.3 and §15.3, and the M20 Group Camera in
 * docs/architecture/m20-runtime-api.md §8, and the M21 visual fidelity members (`ultra`, Render
 * Time, the environment light, Texture Bakes, Grass Fields, Impostors, Shaft Cards and contact
 * shadows) in docs/architecture/m21-runtime-api.md, and the M24 per-pass draw report
 * (`RenderStats.passes`, `tagRenderPass`) in docs/architecture/m24-runtime-api.md §4.
 *
 * @module
 */

export {
  Camera,
  FeltTufts,
  GroupCamera,
  GroupCameraTarget,
  Light,
  Mesh,
  Model,
  PaperCutout,
  ParallaxLayer,
  ParticleEmitter,
  Readability,
  READABILITY_ROLES,
  Water,
} from "./src/components.ts";
export type { ReadabilityRole } from "./src/components.ts";
// M16 §16 (REN-16): the decal Component and its per-Quality limits (the renderer part is lazy).
export { Decal, DECAL_LIMITS } from "./src/decals/decal_component.ts";
export type { ParticlePreset, ParticlePresetName } from "./src/particles/particle_presets.ts";
export { PARTICLE_PRESET_NAMES, PARTICLE_PRESETS } from "./src/particles/particle_presets.ts";
export { emitParticles, ParticleBurst } from "./src/particles/particle_burst.ts";
export type {
  CapturedPixels,
  CaptureOptions,
  MeshLayer,
  MutableRay,
  PickHit,
  PickOptions,
  ProjectedPoint,
  RenderEffects,
  Renderer,
  RendererEngineSeams,
  RendererPreference,
  RenderStats,
  ScreenRect,
  ScreenRectLike,
  ThumbnailTarget,
  ViewOverride,
} from "./src/renderer.ts";
export type { GeneratedContentStats } from "./src/renderer.ts";
export type { GeneratedContentApi } from "./src/backend/generated/generated_content.ts";
export {
  GENERATION_APPLY_BUDGET_MS,
  GENERATION_APPLY_VERTICES,
} from "./src/backend/generated/apply_queue.ts";
export { REGENERATE_DEBOUNCE_MS } from "./src/backend/generated/static_batch_plan.ts";
export { generatedSway, WIND_DEFAULTS } from "./src/backend/generated/generated_wind.ts";
// Since M13: mesh LOD (REN-19) and Chunk LOD (WLD-10).
export {
  LOD_HYSTERESIS,
  LOD_SCREEN_FRACTIONS,
  projectedScreenFraction,
  selectLodLevel,
} from "./src/lod/lod_selection.ts";
export { CHUNK_LOD_DECOR_SCALE } from "./src/backend/generated/chunk_lod.ts";
// Since M13: per-Chunk generation timing (PERF-10, §8.6).
export {
  CHUNK_TIMING_WINDOW,
  ChunkGenerationTiming,
  chunkGenerationTimingOf,
  type ChunkGenerationTotals,
} from "./src/backend/generated/chunk_generation_timing.ts";
// Since M13: water (REN-17).
export type { WaveParams } from "./src/water/water_params.ts";
export {
  snapToWaterGrid,
  WATER_FOLLOW_SNAP_M,
  waveCyclesPerTile,
  waveOffset,
} from "./src/water/water_params.ts";
export { viewDirection } from "./src/editor_view/view_override.ts";
export { encodePng } from "./src/encode_png.ts";
export type { ToonParams } from "./src/materials/toon_params.ts";
export { toonParamsFromStyle, toonSurfaceFromStyle } from "./src/materials/toon_params.ts";
export { threeQuarterPose } from "./src/camera/three_quarter_pose.ts";
export { keyLightDirection, selectNearestLights } from "./src/lighting/light_params.ts";
export { isLayerVisible, LAYER_CULL_DISTANCE } from "./src/culling/layer_culling.ts";
export type { AntialiasMethod, QualityLevel, QualitySettings } from "./src/quality.ts";
// M18 (§8–§10, §13): adaptive resolution, device loss events, Animation LOD, accessibility knobs
// and Screen Flashes.
export type { RenderAccessibility } from "./src/accessibility.ts";
export type { AnimationLodSettings } from "./src/animation_lod.ts";
export type { DynamicResolution } from "./src/dynamic_resolution.ts";
export { DYNAMIC_RESOLUTION_MIN, DYNAMIC_RESOLUTION_STEP } from "./src/dynamic_resolution.ts";
export type { FlashStats, ScreenFlashOptions } from "./src/flash.ts";
export { FLASH_LIMIT_PER_SECOND } from "./src/flash.ts";
export { RenderDeviceLost, RenderDeviceRestored } from "./src/device_events.ts";
export { AUTO_QUALITY_LEVELS, QUALITY_LEVELS, qualitySettings } from "./src/quality.ts";
export type { MaterialKeyParts, RoleClass, ToyMaterialKind } from "./src/materials/material_key.ts";
export { materialKey } from "./src/materials/material_key.ts";
export { DETAIL_RECIPE_VERSIONS } from "./src/materials/detail_params.ts";
export type { StyleBinding } from "./src/materials/style_bindings.ts";
export { STYLE_BINDINGS, STYLE_CHANNELS_UNUSED_IN_M03 } from "./src/materials/style_bindings.ts";
export type { CameraRigName } from "./src/camera/rig_defaults.ts";
export { CAMERA_RIG_DEFAULTS } from "./src/camera/rig_defaults.ts";
export type { FollowSettings } from "./src/camera/rig_settings.ts";
export { resolveFollowSettings } from "./src/camera/rig_settings.ts";
export {
  resolveCameraRig,
  selectUsedCamera,
  usedCameraYawDeg,
} from "./src/camera/active_camera.ts";
export type {
  GroupFraming,
  GroupFramingSettings,
  GroupFramingTarget,
  GroupFramingView,
} from "./src/camera/group_framing.ts";
export { createGroupFraming, frameGroup, frameHalfExtents } from "./src/camera/group_framing.ts";
export {
  GROUP_CAMERA_DEFAULTS,
  GROUP_FRAMING_EXHAUSTIVE_TARGETS,
} from "./src/camera/group_framing_constants.ts";
export type { GroupFramingState } from "./src/camera/group_framing_resource.ts";
export {
  clearGroupFraming,
  GroupFramingResource,
  publishGroupFraming,
} from "./src/camera/group_framing_resource.ts";
export type { SideScrollerFraming, SideScrollerInput } from "./src/camera/side_scroller_framing.ts";
export {
  createSideScrollerFraming,
  stepSideScrollerFraming,
} from "./src/camera/side_scroller_framing.ts";
export { avoidCollision, followPose } from "./src/camera/follow_pose.ts";
export { traumaShake, zoomPunchFovScale } from "./src/camera/shake.ts";
export { blendPose } from "./src/camera/blend.ts";
export { registerRenderAssetLoaders } from "./src/assets/register_render_loaders.ts";
export type { CameraPhysics, RenderPlugin, RenderPluginOptions } from "./src/render_plugin.ts";
export { createRenderPlugin } from "./src/render_plugin.ts";
/** The render error catalog (TAE2xxx), for sibling engine packages and tools. */
export { renderErrors } from "./src/render_errors.ts";
export { renderInfo } from "./src/package_info.ts";
// Since M21 (§2.2): Components, renderer member types and constants of the visual fidelity work.
export { ContactShadow, GrassBender, GrassField, ShaftCard } from "./src/components.ts";
export type { RenderTime } from "./src/render_time.ts";
export type { EnvironmentStats, RenderEnvironment } from "./src/environment.ts";
export { ENVIRONMENT_CHANGE_DELTA_E, ENVIRONMENT_MIN_INTERVAL_S } from "./src/environment.ts";
export type { TextureBakes, TextureBakeStats } from "./src/bakes.ts";
export type { GrassStats, RenderGrass } from "./src/grass/grass_types.ts";
export { GRASS_MAX_BENDERS, GRASS_TILE_M } from "./src/grass/grass_types.ts";
export { GRASS_BENDER_STRIDE, GRASS_MAX_BEND, grassBendOffset } from "./src/grass/grass_bend.ts";
// The Grass Field density helpers live in @toyart/procgen (three-free, so the editor can load them).
export {
  decodeGrassDensity,
  densityCoverage,
  encodeGrassDensity,
  grassGridSize,
  paintDensity,
} from "@toyart/procgen";
export type { GrassDensityDecode, GrassDensityGrid, GrassDensitySource } from "@toyart/procgen";
export type {
  ImpostorStats,
  OwnerBatchStats,
  RenderImpostors,
} from "./src/impostors/impostor_types.ts";
export { IMPOSTOR_FADE_M } from "./src/impostors/impostor_types.ts";
// Since M23 (§4.6, §5.2): Impostor Variants and far shadow cascade caster sizes.
export {
  IMPOSTOR_VARIANTS_DEFAULT,
  impostorVariantSeed,
} from "./src/impostors/impostor_variants.ts";
export { casterRadiusM, farCasterMinRadiusM } from "./src/shadows/caster_radius.ts";
export { type LevelWarmUpTimings, WARM_UP_FRAMES } from "./src/pipeline_warm_up.ts";
// Since M21 (§15.2): the Toy Figure seam the engine glue fills.
export type {
  ToyFigureClip,
  ToyFigureClipTrack,
  ToyFigureFaceAtlas,
  ToyFigureModel,
  ToyFigureModelSource,
} from "./src/figures/toy_figure_models.ts";
export {
  TOY_FIGURE_MESH_ASSET,
  TOY_FIGURE_MODELS_RESOURCE,
} from "./src/figures/toy_figure_models.ts";
// Since M24 (§2.2, §4.1): the per-pass draw report (PERF-17).
export type { RenderPassName, RenderPassReport, RenderPassStats } from "./src/render_passes.ts";
export { tagRenderPass } from "./src/backend/passes/render_pass_tags.ts";
