/**
 * `@toyart/engine/kit`: the Gameplay Kit (M16 contract §3–§16, ADR 0103), an opt-in entry. Add
 * `createKitPlugin(options)` to a Project's `plugins` to get interactables, collectibles and the
 * server-validated pickup, checkpoints and respawn, Signals and logic wiring, health and damage, NPC
 * state machines and steering, pathfinding over Walkable Data, Spawners, platformer enemies,
 * dialogue and Flags, Build Mode, World Transformation Events and decals. Local rules offline,
 * server-validated rules online. A Game that never imports this entry pays nothing for it.
 *
 * Guide: docs/gameplay-kit.md.
 *
 * @module
 */

// §3.1: the kit Plugin and options.
export type { KitFeature, KitOptions, ResolvedKitOptions } from "./src/kit/kit_options.ts";
export { KIT_DEFAULTS, KIT_FEATURES, resolveKitOptions } from "./src/kit/kit_options.ts";
export { createKitPlugin, KIT_REPLICATED_COMPONENTS, kitPlugins } from "./src/kit/kit_plugin.ts";
// §3.2: who simulates.
export { kitSimulatesHere } from "./src/kit/kit_simulates_here.ts";
// §3.3: events.
export {
  CheckpointReached,
  Damaged,
  DialogueEnded,
  DialogueStarted,
  Died,
  FlagChanged,
  Interacted,
  ItemCollected,
  ItemRejected,
  NpcStateChanged,
  Respawned,
  SignalChanged,
  Spawned,
  Stomped,
  TransformationFinished,
  TransformationStarted,
  WaveStarted,
} from "./src/kit/kit_events.ts";
// §4–§13: Components.
export {
  Checkpoint,
  Collectible,
  ContactDamage,
  DialogueSpeaker,
  Health,
  Interactable,
  NpcBrain,
  PathFollower,
  Patrol,
  PressurePlate,
  Respawner,
  SignalGate,
  SignalMover,
  SignalSwitch,
  SignalTimer,
  SpawnedBy,
  Spawner,
  Stompable,
} from "./src/kit/kit_components.ts";
// §3.4–§3.5: Flags and items.
export type { FlagScope, FlagsResource } from "./src/kit/flags/flags_resource.ts";
export { FLAG_NAME_PATTERN, isFlagName, MAX_FLAG_NAME_LENGTH } from "./src/kit/flags/flag_names.ts";
export type { KitItems } from "./src/kit/items/items_resource.ts";
// §4, §6, §7: Resource types.
export type { InteractionFocus } from "./src/kit/interaction/interaction_focus.ts";
export type { ScreenFade } from "./src/kit/checkpoints/screen_fade.ts";
export type { Signals } from "./src/kit/signals/signals_resource.ts";
// §8: damage.
export type { DamageHit, DamageOutcome } from "./src/kit/combat/apply_damage.ts";
export { applyDamage } from "./src/kit/combat/apply_damage.ts";
export { HIT_STOP_HOLD } from "./src/kit/combat/hit_stop.ts";
// §9: steering.
export type { ArriveParams, SteeringParams, WanderParams } from "./src/kit/npc/steering.ts";
export { arrive, flee, seek, wander } from "./src/kit/npc/steering.ts";
// §10.2: pathfinding (the pure functions of @toyart/world, for Games that import only the engine).
export type {
  FindPathOptions,
  NavMap,
  PathStatus,
  WalkableGrid,
  WalkableGridOptions,
} from "@toyart/world";
export {
  createNavMap,
  createWalkableGrid,
  findPath,
  NAV_DEFAULTS,
  walkableGridFromCritical,
} from "@toyart/world";
// §11: the Spawner schedule.
export type {
  SpawnDecision,
  SpawnScheduleConfig,
  SpawnScheduleInput,
  SpawnScheduleState,
} from "./src/kit/spawners/spawn_schedule.ts";
export {
  createSpawnDecision,
  createSpawnScheduleState,
  secondsToTicks,
  spawnAreaOffset,
  spawnSchedule,
} from "./src/kit/spawners/spawn_schedule.ts";
// §13: dialogue.
export type {
  DialogueChoice,
  DialogueCondition,
  DialogueDocument,
  DialogueEffect,
  DialogueNode,
} from "./src/kit/dialogue/dialogue_format.ts";
export {
  assertValidDialogue,
  DIALOGUE_LIMITS,
  dialogueFormat,
  dialogueProblems,
} from "./src/kit/dialogue/dialogue_format.ts";
export type { DialogueSession, StartDialogueOptions } from "./src/kit/dialogue/dialogue_runtime.ts";
export { startDialogue } from "./src/kit/dialogue/dialogue_runtime.ts";
// §14: Build Mode.
export type {
  BuildMode,
  BuildModeActions,
  BuildModeOptions,
  BuildPaletteEntry,
  BuildTarget,
} from "./src/kit/building/build_mode.ts";
export { BUILD_MODE_ACTIONS, createBuildMode } from "./src/kit/building/build_mode.ts";
// §15: World Transformation Events.
export type {
  WorldTransformationDocument,
  WorldTransformationStage,
} from "./src/kit/transformations/transformation_format.ts";
export {
  assertValidTransformation,
  transformationLengthS,
  transformationProblems,
  WORLD_TRANSFORMATION_LIMITS,
  worldTransformationFormat,
} from "./src/kit/transformations/transformation_format.ts";
export type { WorldTransformations } from "./src/kit/transformations/world_transformations.ts";
// §16: decals (the Component is @toyart/render's).
export { Decal, DECAL_LIMITS } from "@toyart/render";
export type { SpawnDecalOptions } from "./src/kit/decals/spawn_decal.ts";
export { spawnDecal } from "./src/kit/decals/spawn_decal.ts";
