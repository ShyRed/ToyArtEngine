/**
 * @toyart/world: Levels, Prefabs, entity documents, Chunk Keys and World dumps (M04).
 *
 * - Levels: code Levels (`defineLevel`) and Level documents (`level` v2), the `level` Resource
 *   (requests at Tick boundaries), Level Scripts, Spawn Points and Level Portals, saving and hot
 *   apply (WLD-01, WLD-02, WLD-14).
 * - Prefabs: instances, overrides, variants and nesting, spawned by name (WLD-03).
 * - Entity documents: Stable IDs, references, serialization purposes and the World dump
 *   (WLD-04, CORE-12, DEV-16); persistence flags (WLD-15).
 * - Chunk Keys; a Level is one Chunk (WLD-08, WLD-12).
 *
 * Imports core, assets and style; physics, render and the Perspective are reached by Resource
 * name. The binding API contract is docs/architecture/m04-runtime-api.md §5–§9.
 *
 * @module
 */

export type { ChunkKey, MutableChunkKey } from "./src/chunks/chunk_key.ts";
export {
  CHUNK_KEY_LIMIT,
  CHUNK_SIZE_M,
  chunkCenter,
  chunkContains,
  chunkKeyFromId,
  chunkKeyId,
  chunkKeyOf,
  chunkKeysEqual,
  chunkKeyToString,
  chunkOrigin,
  levelChunkKey,
  parseChunkKey,
} from "./src/chunks/chunk_key.ts";
export { chunkDistance, chunkNeighborhood } from "./src/chunks/chunk_neighborhood.ts";
export { AtSpawnPoint } from "./src/components/at_spawn_point.ts";
export { LevelPortal } from "./src/components/level_portal.ts";
export { Persistence } from "./src/components/persistence.ts";
export { PrefabInstance } from "./src/components/prefab_instance.ts";
export { SpawnPoint } from "./src/components/spawn_point.ts";
export type {
  ComponentPatchDocument,
  DocumentData,
  EntityDocument,
  EntityRef,
} from "./src/entities/entity_document.ts";
export type {
  SerializedEntities,
  SerializeEntitiesOptions,
} from "./src/entities/serialize_entities.ts";
export { serializeEntities } from "./src/entities/serialize_entities.ts";
export type { SpawnEntityDocumentsOptions } from "./src/entities/spawn_entity_documents.ts";
export { spawnEntityDocuments } from "./src/entities/spawn_entity_documents.ts";
export type { DumpWorldOptions, WorldDumpDocument } from "./src/entities/world_dump.ts";
export { dumpWorld, loadWorldDump, worldDumpFormat } from "./src/entities/world_dump.ts";
export { describeWorldDumpDifferences, equalWorldDumps } from "./src/entities/equal_world_dumps.ts";
export { restoreWorldDump } from "./src/entities/restore_world_dump.ts";
export { allocateStableId } from "./src/ids/allocate_stable_id.ts";
export type { LevelContext, LevelDefinition, LevelSource } from "./src/level/level_definition.ts";
export { defineLevel, isLevelDefinition } from "./src/level/level_definition.ts";
export type { LevelCameraRig, LevelDocument, LevelSettings } from "./src/level/level_document.ts";
export { LEVEL_CAMERA_RIGS } from "./src/level/level_document.ts";
export { levelFormat } from "./src/level/level_format.ts";
export type { LevelRecipeSetting } from "./src/level/level_recipe_setting.ts";
export {
  assertLevelRecipeSetting,
  checkLevelRecipeSetting,
  LEVEL_RECIPE_NAME_PATTERN,
  LEVEL_RECIPE_OVERRIDE_KEY_PATTERN,
  MAX_LEVEL_RECIPE_OVERRIDES,
  MAX_LEVEL_RECIPE_STRING_LENGTH,
} from "./src/level/level_recipe_setting.ts";
export type {
  ChunkBounds,
  OpenWorldSetting,
  StreamingRingRadii,
} from "./src/level/open_world_setting.ts";
export {
  checkOpenWorldSetting,
  DEFAULT_STREAMING_RINGS,
  MAX_STREAMING_RING_RADIUS,
  readOpenWorldSetting,
} from "./src/level/open_world_setting.ts";
export { LevelFellOut } from "./src/level/level_events.ts";
export { runLevelScript } from "./src/level/run_level_script.ts";
export type {
  LateTickBoundaryScheduler,
  LevelControl,
  LevelPhase,
  LevelRequestOptions,
  LevelTransition,
  LoadLevelOptions,
  TickBoundaryScheduler,
} from "./src/level/level_control.ts";
export {
  createLateTickBoundaryScheduler,
  createLevelControlResource,
  loadLevel,
} from "./src/level/level_control.ts";
export type { LevelScript, LevelScripts } from "./src/level/level_scripts.ts";
export { findSpawnPoint, placeAtSpawnPoint } from "./src/level/spawn_points.ts";
export type { LevelSaveOptions } from "./src/level/save_level.ts";
export { levelDocumentFromWorld } from "./src/level/save_level.ts";
export type { ImplicitComponentFilter } from "./src/level/implicit_components.ts";
export { registerImplicitComponent } from "./src/level/implicit_components.ts";
export type { LevelDiff } from "./src/level/hot_apply.ts";
export { applyLevelDiff, diffResolvedLevels } from "./src/level/hot_apply.ts";
export type { ResolvedLevel, ResolvedLevelEntry } from "./src/seams.ts";
export type { PrefabDocument } from "./src/prefabs/prefab_document.ts";
export { prefabFormat } from "./src/prefabs/prefab_format.ts";
export type { PrefabLibrary, ResolvedEntry, ResolvedPrefab } from "./src/prefabs/prefab_library.ts";
export type { SpawnPrefabOptions } from "./src/prefabs/spawn_prefab.ts";
export { spawnPrefab } from "./src/prefabs/spawn_prefab.ts";
export type { PrefabSaveOptions } from "./src/prefabs/save_prefab.ts";
export { prefabDocumentFromWorld } from "./src/prefabs/save_prefab.ts";
export { applyOverridesToPrefab, instanceOverrides } from "./src/prefabs/prefab_overrides.ts";
export type { DocumentChange } from "./src/documents/document_diff.ts";
export { diffDocuments } from "./src/documents/document_diff.ts";
export type { MergeConflict, MergeResult } from "./src/documents/merge_documents.ts";
export { mergeDocuments } from "./src/documents/merge_documents.ts";
export {
  componentJsonSchema,
  levelJsonSchema,
  prefabJsonSchema,
  worldDumpJsonSchema,
} from "./src/schemas/document_schemas.ts";
export type { WorldPluginOptions } from "./src/world_plugin.ts";
export { createWorldPlugin } from "./src/world_plugin.ts";
export { worldErrors } from "./src/world_errors.ts";
export { worldInfo } from "./src/package_info.ts";

// M10 §7.2 (WLD-13): the spatial index of networked and replicated Entities.
export type { SpatialEntry } from "./src/spatial/spatial_index.ts";
export { DEFAULT_SPATIAL_CELL_SIZE_M, SpatialIndex } from "./src/spatial/spatial_index.ts";
export {
  SPATIAL_INDEX_COMPONENTS,
  SpatialIndexResource,
  spatialIndexSystem,
} from "./src/spatial/spatial_index_system.ts";

// M13 §5, §6.1 (WLD-07, WLD-09, PERF-10): Streaming Rings, the frame budget and Floating Origin helpers.
export type {
  ChunkState,
  ChunkStreamerOptions,
  ChunkTransition,
} from "./src/streaming/chunk_streamer.ts";
export { ChunkStreamer } from "./src/streaming/chunk_streamer.ts";
export { RING_HYSTERESIS_M, RingCenter } from "./src/streaming/ring_center.ts";
export type { FrameBudgetStats } from "./src/streaming/frame_budget.ts";
export {
  FRAME_BUDGET_WINDOW,
  FrameBudget,
  STREAMING_FRAME_BUDGET_MS,
} from "./src/streaming/frame_budget.ts";
export type { FloatingOriginOptions } from "./src/origin/floating_origin.ts";
export {
  DEFAULT_RECENTER_THRESHOLD_M,
  floatingOriginProblems,
  recenterTarget,
  toLocalPosition,
  toWorldPosition,
} from "./src/origin/floating_origin.ts";

// M16 §10.2 (WLD-16): walkable grids, Nav Maps and pathfinding (pure; tree-shaken unless imported).
export type { WalkableGrid, WalkableGridOptions } from "./src/nav/walkable_grid.ts";
export { createWalkableGrid, walkableGridFromCritical } from "./src/nav/walkable_grid.ts";
export type { NavMap } from "./src/nav/nav_map.ts";
export { createNavMap } from "./src/nav/nav_map.ts";
export type { FindPathOptions, PathStatus } from "./src/nav/find_path.ts";
export { findPath, NAV_DEFAULTS } from "./src/nav/find_path.ts";
