/**
 * @toyart/physics: Rapier 3D (WASM) integration for every Perspective, including 2.5D through Axis
 * Locks.
 *
 * - Rigid bodies, colliders and joints built from ECS Components (the source of truth); Rapier
 *   objects are derived state behind an internal slot map.
 * - Collision Layers, scene queries (`raycast`, `shapeCast`, `overlap`) and trigger/contact events.
 * - Character Controllers on Rapier's kinematic character controller, driven by pure intent data,
 *   with a game-feel state machine (coyote time, jump buffer, variable jump, apex hang, wall jump,
 *   dash, stun) on top.
 * - Moving platforms (`platformPath`), one-way platforms, impulses, knockback, explosions,
 *   teleport and a physics debug view.
 *
 * Imports only `@toyart/core`. Rapier is loaded through a single dynamic `import()` in the
 * Plugin's async `load`, so the static import graph of this module (and of `@toyart/engine`) never
 * contains it. The binding API contract is docs/architecture/m02-runtime-api.md §4–§7.
 *
 * @module
 */

// Components and per-mode Character Controller defaults
export { RigidBody } from "./src/components/rigid_body.ts";
export { Collider } from "./src/components/collider.ts";
export { CHARACTER_DEFAULTS, CharacterController } from "./src/components/character_controller.ts";
export { CharacterState } from "./src/components/character_state.ts";
export { CharacterIntent } from "./src/components/character_intent.ts";
export { PlatformPath } from "./src/components/platform_path.ts";
export { Joint } from "./src/components/joint.ts";

// Events
export {
  ContactEnded,
  ContactImpact,
  ContactStarted,
  TriggerEntered,
  TriggerExited,
} from "./src/contact_events.ts";
export { CharacterJumped, CharacterLanded } from "./src/character_events.ts";

// Resource "physics"
export type {
  PhysicsStats,
  PhysicsWorld,
  QueryOptions,
  QueryShape,
  RaycastHit,
  ShapeCastHit,
} from "./src/physics_world.ts";

// Collision Layers
export type { CollisionLayer, CollisionLayers } from "./src/collision_layers.ts";
export { DEFAULT_COLLISION_LAYERS, DEFAULT_IGNORED_LAYER_PAIRS } from "./src/collision_layers.ts";

// Plugin
export type { PhysicsOptions } from "./src/physics_options.ts";
export { defaultPhysicsOptions } from "./src/physics_options.ts";
export { createPhysicsPlugin } from "./src/physics_plugin.ts";

// Helpers
export type { ExplodeOptions } from "./src/impulses.ts";
export { applyImpulse, applyKnockback, explode } from "./src/impulses.ts";
export type { TeleportOptions } from "./src/teleport.ts";
export { teleport } from "./src/teleport.ts";
export { freezeBody, physicsStats } from "./src/streaming.ts";
export type { JumpPhysics } from "./src/jump_physics.ts";
export { jumpPhysics, launchSpeedFor } from "./src/jump_physics.ts";
export { samplePlatformPath } from "./src/platforms/platform_path_eval.ts";

// Critical Data colliders (M12 §13.2): pure builders for the engine's runtime Entities
export type {
  ColliderData,
  HeightfieldOptions,
  WallBox,
} from "./src/critical/critical_colliders.ts";
export {
  heightfieldFromTerrain,
  proxyCollider,
  wallBoxes,
} from "./src/critical/critical_colliders.ts";

/** The physics error catalog (TAE6xxx), for sibling engine packages and tools. */
export { physicsErrors } from "./src/physics_errors.ts";
export { physicsInfo } from "./src/package_info.ts";
export type { PhysicsAssists } from "./src/assists.ts";
export { DEFAULT_PHYSICS_ASSISTS } from "./src/assists.ts";
