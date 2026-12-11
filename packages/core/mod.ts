/**
 * @toyart/core: the foundation every other package builds on.
 *
 * - ECS `World`: Entities are plain objects of serializable Component data, typed by Component
 *   name through the {@link ComponentTypes} map; queries by Component names.
 * - Systems are plain functions `(world, ctx) => void` run by a scheduler in fixed phases.
 * - Simulation loop and time: fixed-step accumulator, catch-up cap, pause, time scale, stepping.
 * - Events with per-reader cursors, math helpers (float64 World Positions), seeded random.
 * - Plugins and the registry, actionable errors (`ToyArtError`) and category loggers.
 *
 * Core depends on no other `@toyart/*` package, no npm package and not on the DOM.
 * The binding API contract is docs/architecture/m01-runtime-api.md §3, with the M02 additions in
 * docs/architecture/m02-runtime-api.md §3 (Plugin load, Tick-boundary callbacks, Perspective,
 * inclusive timer windows, World hash), the M03 additions in docs/architecture/m03-runtime-api.md
 * §2.1 (visual Components, easing curves) and the M04 additions in
 * docs/architecture/m04-runtime-api.md §4 (serialization flags, versions and migrations, Stable IDs,
 * the document codec, Tick holds) and the M12 additions in docs/architecture/m12-runtime-api.md
 * §11.1 (decoded Critical Data types and accessors) and the M24 Work Queues in
 * docs/architecture/m24-runtime-api.md §3.1 (`WorkQueue`, `WorkQueues`, `createCountedQueue`).
 *
 * @module
 */

export type {
  ComponentName,
  ComponentTypes,
  EventName,
  EventTypes,
  ResourceName,
  ResourceTypes,
} from "./src/ecs/type_maps.ts";
export type {
  AssetTypeName,
  BooleanField,
  ColorField,
  ColorRef,
  EntityField,
  EnumField,
  FieldData,
  FieldDef,
  Fields,
  FieldsData,
  Hex,
  HexField,
  IntegerField,
  ListField,
  LiteralField,
  NumberField,
  ObjectField,
  OptionalField,
  Quat,
  QuatField,
  RangeField,
  RecordField,
  StringField,
  TickField,
  Unit,
  VariantField,
  Vec2,
  Vec2Field,
  Vec3,
  Vec3Field,
} from "./src/ecs/schema.ts";
export { assertNever, field } from "./src/ecs/schema.ts";
export {
  copyData,
  createData,
  equalsData,
  mergeData,
  validateData,
} from "./src/ecs/field_values.ts";
export type { ComponentData, ComponentDefinition, ComponentOptions } from "./src/ecs/component.ts";
export { defineComponent } from "./src/ecs/component.ts";
export type { ComponentMigration, MigrationMode } from "./src/ecs/component_migration.ts";
export { checkComponentMigrations, migrateComponentData } from "./src/ecs/component_migration.ts";
export type { MigrationPaths } from "./src/ecs/leaf_paths.ts";
export { checkNoDroppedLeaves, leafPaths } from "./src/ecs/leaf_paths.ts";
export type { StableIds } from "./src/ecs/stable_ids.ts";
export {
  ENTRY_ID_PATTERN,
  isLocalRef,
  isStableId,
  STABLE_ID_PATTERN,
} from "./src/ecs/stable_ids.ts";
export type {
  DecodeComponentOptions,
  DocumentPurpose,
  EncodeComponentOptions,
} from "./src/ecs/document_codec.ts";
export {
  decodeComponentData,
  encodeComponentData,
  rebaseTickFields,
  setFieldAtPath,
} from "./src/ecs/document_codec.ts";
export { fieldsJsonSchema } from "./src/ecs/json_schema.ts";
export { join as joinDocumentPath } from "./src/ecs/field_value_helpers.ts";
export type { DeepPartial, Entity, EntityId, EntityWith, SpawnData } from "./src/ecs/entity.ts";
export type { World } from "./src/ecs/world.ts";
export type { Query, QuerySpec, Unsubscribe } from "./src/ecs/query.ts";
export type { HashWorldOptions } from "./src/ecs/hash_world.ts";
export { hashWorld } from "./src/ecs/hash_world.ts";
export type { ResourceData, ResourceDefinition } from "./src/ecs/resource.ts";
export { defineResource } from "./src/ecs/resource.ts";
export type { EventData, EventDefinition } from "./src/events/event.ts";
export { defineEvent } from "./src/events/event.ts";
export type { EventBus, EventReader, SystemEvents } from "./src/events/event_bus.ts";
export type { FramePhase, Phase, TickPhase } from "./src/schedule/phase.ts";
export { PHASES } from "./src/schedule/phase.ts";
export type {
  QuerySpecs,
  SystemContext,
  SystemDefinition,
  SystemFunction,
} from "./src/schedule/system.ts";
export { defineSystem } from "./src/schedule/system.ts";
export type {
  AnySystemDefinition,
  BehaviorDefinition,
  Plugin,
  PluginContext,
} from "./src/schedule/plugin.ts";
export { defineBehavior, definePlugin } from "./src/schedule/plugin.ts";
export type {
  RegisteredComponent,
  RegisteredSystem,
  RegistryView,
} from "./src/schedule/registry.ts";
export type { FrameTime, TickTime, TimeControl } from "./src/loop/time.ts";
export { MIN_ASSIST_SCALE, timer } from "./src/loop/time.ts";
export type { ProfileReport, ProfileStat, SystemTiming } from "./src/profiling/profile_report.ts";
export { PROFILE_WINDOW_FRAMES } from "./src/profiling/profile_report.ts";
export type { SimulationProfiler } from "./src/profiling/system_profiler.ts";
export type { LongFrame, LongFrameCause } from "./src/profiling/long_frames.ts";
export { LONG_FRAME_MS } from "./src/profiling/long_frames.ts";
export type {
  FrameReport,
  Simulation,
  SimulationOptions,
  SystemErrorPolicy,
} from "./src/loop/simulation.ts";
export { createSimulation } from "./src/loop/simulation.ts";
export { corePlugin } from "./src/core_plugin.ts";
// Work Queues and the settle signal (QA-24, M24 §3.1, ADR 0131).
export type {
  CountedQueue,
  PendingWork,
  SettleOptions,
  SettleReport,
  WorkQueue,
  WorkQueues,
} from "./src/work/work_queue.ts";
export { createCountedQueue } from "./src/work/counted_queue.ts";
/** Internal seams of the Work Queue Registry for engine wiring (Frame source, disposal). */
export type { NextFrame, WorkQueuesSeams } from "./src/work/work_queues.ts";
export { workQueuesSeams } from "./src/work/work_queues.ts";
export { applyHierarchy } from "./src/ecs/hierarchy_system.ts";
export { syncHierarchy } from "./src/ecs/sync_hierarchy.ts";
export type { HotReplaceReport } from "./src/schedule/hot_replace.ts";
export type { Perspective, PerspectiveState } from "./src/perspective.ts";
export { PERSPECTIVES } from "./src/perspective.ts";
export type { FloatingOrigin } from "./src/ecs/builtin_components.ts";
export {
  FLOATING_ORIGIN_TILE_M,
  Hidden,
  Name,
  Parent,
  Transform,
  Uid,
} from "./src/ecs/builtin_components.ts";
export type { DebugDraw, DebugDrawBuffer } from "./src/debug/debug_draw.ts";
export { vec2 } from "./src/math/vec2.ts";
export { vec3 } from "./src/math/vec3.ts";
export { quat } from "./src/math/quat.ts";
export {
  clamp,
  damp,
  degToRad,
  inverseLerp,
  lerp,
  radToDeg,
  remap,
  wrapAngle,
} from "./src/math/scalar.ts";
export type { EaseName } from "./src/math/easing.ts";
export { curveIO, ease, EASE_NAMES, easeCurveIO, isEaseName } from "./src/math/easing.ts";
export type { SpringParams } from "./src/math/spring.ts";
export { springStep } from "./src/math/spring.ts";
export { fromOriginRelative, toOriginRelative } from "./src/math/origin.ts";
export type { Seed, SeedPart } from "./src/random/derive_seed.ts";
export { deriveSeed } from "./src/random/derive_seed.ts";
export { SeededRandom } from "./src/random/seeded_random.ts";
export { murmur3 } from "./src/random/murmur3.ts";
export type { ErrorCode, ValidationProblem } from "./src/errors/toyart_error.ts";
export { isToyArtError, ToyArtError } from "./src/errors/toyart_error.ts";
export type { ErrorTemplate } from "./src/errors/define_errors.ts";
export { defineErrors, errorTemplate } from "./src/errors/define_errors.ts";
export { didYouMean, formatDidYouMean } from "./src/errors/did_you_mean.ts";
export { coreErrors } from "./src/errors/core_errors.ts";
export type { Logger, LogLevel, LogRecord } from "./src/log/logger.ts";
export { addLogSink, captureLogs, getLogger, setLogLevel } from "./src/log/logger.ts";
// Decoded Critical Data (M12 §11.1): types, the criticalData Resource key, pure accessors.
export type {
  CriticalChunk,
  CriticalDataStore,
  CriticalOutputData,
  CriticalStepOutput,
  GameplayObject,
  LayoutGrid,
  LayoutRoomData,
  ProxyShapeData,
  TerrainField,
  WalkableCells,
} from "./src/critical/critical_types.ts";
export {
  CRITICAL_CHUNK_SIZE_M,
  criticalDataKey,
  LAYOUT_CELL,
} from "./src/critical/critical_types.ts";
export { findOutput, layoutCellAt, terrainHeightAt } from "./src/critical/critical_accessors.ts";
export type { PackageInfo } from "./src/package_info.ts";
export { coreInfo } from "./src/package_info.ts";
