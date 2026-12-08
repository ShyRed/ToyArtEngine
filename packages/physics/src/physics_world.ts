/**
 * The `physics` Resource (PHY-05; M02 contract §4.5): readiness, layers, gravity, the debug view
 * flag, stats, scene queries, `settle()` and `reset()`.
 *
 * Inputs and outputs are World Positions (float64); the conversion to Rapier's origin-relative f32
 * space happens only in `src/sync/origin_convert.ts` (invariant P2). Queries see the world as of
 * the last completed Rapier step (invariant P4).
 *
 * The implementation of the Resource is `physics_world_state.ts`.
 *
 * @module
 */

import type { PhysicsAssists } from "./assists.ts";
import type { EntityId, Quat, Vec3 } from "@toyart/core";
import type { CollisionLayer } from "./collision_layers.ts";

/** Shapes for shapeCast and overlap. Rotation defaults to identity. */
export type QueryShape =
  | { readonly kind: "sphere"; readonly radius: number }
  /** Full size, like collider.shape.box.size and mesh.size. */
  | { readonly kind: "box"; readonly size: Readonly<Vec3>; readonly rotation?: Readonly<Quat> }
  /** Total height along the (rotated) Y axis, caps included, like collider.shape.capsule. */
  | {
    readonly kind: "capsule";
    readonly height: number;
    readonly radius: number;
    readonly rotation?: Readonly<Quat>;
  };

/** Options of every scene query. */
export interface QueryOptions {
  /** Only colliders on these layers. Default: every layer. Masks are cached by list content, so an inline array literal is fine. */
  readonly layers?: readonly CollisionLayer[];
  /** Ignore this Entity's colliders (the caster itself). */
  readonly exclude?: EntityId | null;
  /** Hit sensors too. Default false. */
  readonly includeSensors?: boolean;
}

/** Reused by the next query of the same kind: copy what you keep. */
export interface RaycastHit {
  readonly entity: EntityId;
  /** Meters along the normalized direction. */
  readonly distance: number;
  /** World Position (float64). */
  readonly point: Readonly<Vec3>;
  /** Unit surface normal at the hit, pointing away from the hit collider. */
  readonly normal: Readonly<Vec3>;
}

/** A shapeCast hit; reused by the next shapeCast. */
export interface ShapeCastHit extends RaycastHit {}

/** Counters of the physics World (diagnostics; never hashed, never read by Systems). */
export interface PhysicsStats {
  readonly bodies: number;
  readonly awakeBodies: number;
  readonly colliders: number;
  readonly characters: number;
  readonly joints: number;
  /**
   * Duration of the last world.step in ms (performance.now around the call; diagnostics only, see
   * the invariant-4 exception in §4.5).
   */
  readonly stepMs: number;
  /** Rapier steps since the World was (re)created, settle steps included. */
  readonly steps: number;
  /** Capped events dropped since the Game started. */
  readonly droppedEvents: number;
  /**
   * Since M13 (§8.2): time spent creating and removing the Rapier objects of Entities with the
   * `streamedChunk` Component in the last Tick, ms (wall clock, diagnostics and the Open World's
   * per-Frame budget only).
   */
  readonly streamedColliderMs: number;
}

/** Resource "physics" (ResourceTypes.physics = PhysicsWorld; also game.physics). */
export interface PhysicsWorld {
  /** False until the Plugin's load() finished creating the Rapier World. Queries before that return null / 0. */
  readonly ready: boolean;
  /** Layer names in bit order. */
  readonly layers: readonly CollisionLayer[];
  /**
   * Since M08 (§15.2): the collision layer names in bit order as plain strings (the same list as
   * {@link layers}), for the editor's layer dropdown.
   */
  readonly layerNames: readonly string[];
  /** Rigid-body gravity (m/s²). setGravity applies from the next step. */
  readonly gravity: Readonly<Vec3>;
  setGravity(gravity: Readonly<Vec3>): void;
  /** Draw colliders, contacts, sensors and controller ground rays (PHY-20). Visible only while debugDraw.enabled. Default false. */
  debugView: boolean;
  /**
   * Since M18 (A11Y-07, §13.6): coyote time and jump buffer scales of Player-input Character
   * Controllers (Jump Assist). Default { coyoteTimeScale: 1, jumpBufferScale: 1 }.
   */
  assists: PhysicsAssists;
  readonly stats: Readonly<PhysicsStats>;
  /** Closest hit along the ray, or null. `direction` need not be normalized (zero length: TAE6301). */
  raycast(
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    maxDistance: number,
    options?: QueryOptions,
  ): Readonly<RaycastHit> | null;
  /** Sweep `shape` from `origin` along `direction`; first hit or null. A shape that starts overlapping hits at distance 0. */
  shapeCast(
    shape: QueryShape,
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    maxDistance: number,
    options?: QueryOptions,
  ): Readonly<ShapeCastHit> | null;
  /** Writes the Entities overlapping `shape` at `position` into `out` (cleared first, ascending id, each once) and returns the count. */
  overlap(
    shape: QueryShape,
    position: Readonly<Vec3>,
    out: EntityId[],
    options?: QueryOptions,
  ): number;
  /**
   * One regular Rapier step (events queued for the next physics.step) plus writeback, outside
   * phases (TAE1110), so queries and controllers see every body created since the last step.
   * Engine calls it after every Level load; tests that spawn bodies outside a Level call it before
   * stepping. No-op before ready.
   */
  settle(): void;
  /**
   * Since M08 (§15.2, editor use): applies transform and collider changes to the physics world now,
   * without stepping: the comparison of `physics.sync` (rebuilds, teleports, the Floating Origin
   * shift, one-way tops), no step, no events, no writeback. The debug view and the next step see
   * the new poses; scene queries see them after the next step. Outside phases (TAE1110). No-op
   * before ready.
   */
  syncNow(): void;
  /**
   * Free the Rapier World and create an empty one (fresh handle space, so a Level loaded twice
   * behaves identically). Outside phases (TAE1110); TAE6005 while any physics Entity exists.
   * Engine calls it inside loadLevel after the despawn-all flush.
   */
  reset(): void;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    physics: PhysicsWorld;
  }
}

/** Internal: the implementation of the Resource (re-exported for the physics Systems). */
export type { PhysicsWorldState } from "./physics_world_state.ts";
