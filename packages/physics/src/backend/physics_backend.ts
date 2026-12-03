/**
 * The internal backend seam between the physics Systems and Rapier (M02 contract §16.2, fixed by
 * stream 0). Not exported from mod.ts.
 *
 * All positions are origin-relative (the Systems and the Resource convert through
 * `src/sync/origin_convert.ts`, invariant P2). Every out-parameter is reused by the caller.
 *
 * Stream P1 owns the Rapier implementation (`rapier_backend.ts`) except `moveCharacter`, and the
 * fake's bodies, queries and event buffers (`testing/fake_backend.ts`); stream P2 owns
 * `rapier_character.ts` and `testing/fake_character.ts`, to which the two backends delegate.
 *
 * @module
 */

import type { Entity, EntityId, Logger, Quat, Vec3, World } from "@toyart/core";
import type { SlotRecord } from "../sync/slot_record.ts";
import type { ResolvedPhysicsOptions } from "../physics_options.ts";
import type { QueryShape } from "../physics_world.ts";

/** One character move: own movement plus the carry of the platform under it (§5.5 step 8). */
export interface CharacterMoveRequest {
  readonly entity: EntityId;
  /** Own movement this Tick (no downward stick, §5.5 step 8). */
  readonly desired: Readonly<Vec3>;
  /** Carrier delta (zero when not carried). */
  readonly carry: Readonly<Vec3>;
  /** Excluded from the carry pass. */
  readonly carrier: EntityId | null;
  /** Lane-locked move (§5.3) for both passes. */
  readonly lockZ: boolean;
  /** Prebuilt per character; reads JS caches only (P6). Also used by the ground cast. */
  readonly ignoreOneWay: (collider: number) => boolean;
}

/** Reused by the caller: the backend overwrites every field. */
export interface CharacterMoveResult {
  readonly applied: Vec3;
  kccGrounded: boolean;
  /** Ground per §5.5 step 8 (collision, else downward cast); null when none was found this Tick. */
  ground: EntityId | null;
  readonly groundNormal: Vec3;
  groundIsOneWay: boolean;
  groundIsDriven: boolean;
  /** 0 = no wall. */
  wallNormalX: number;
  ceiling: boolean;
  /** True when the lane-locked fallback replaced a slide this Tick (tests, debug view). */
  laneClamped: boolean;
}

/** One query hit; `entity` is resolved through the slot map (never a dead Entity). */
export interface BackendHit {
  entity: EntityId;
  distance: number;
  readonly point: Vec3;
  readonly normal: Vec3;
}

/** Preallocated pair buffer (capacity grows only at body creation, never per Tick). */
export interface PairBuffer {
  count: number;
  /** trigger (trigger events) or a (contact events). */
  readonly first: Int32Array;
  /** other or b. */
  readonly second: Int32Array;
  /** 0 left, 1 despawned, 2 disabled (exits only). */
  readonly reason: Uint8Array;
}

/** A pair buffer with the force data of contactImpact. */
export interface ImpactBuffer extends PairBuffer {
  readonly force: Float64Array;
  /** x, y, z per entry. */
  readonly direction: Float64Array;
}

/** Filled by step(), settle(), removeEntity() and rebuilds; sorted, capped and emitted by physics.step (§4.8). */
export interface PhysicsEventBuffers {
  readonly triggerEntered: PairBuffer;
  readonly triggerExited: PairBuffer;
  readonly contactStarted: PairBuffer;
  readonly contactEnded: PairBuffer;
  readonly contactImpact: ImpactBuffer;
  /** Empties every buffer after emission. */
  clear(): void;
}

/** How the debug view colors a collider (§6.6). */
export type DebugBodyClass = "static" | "dynamic" | "sleeping" | "driven" | "character";

/** Created once by physics.debugDraw; the backend calls it for every collider (§6.6). */
export interface DebugVisitor {
  /** Primitive shapes from slot data. size: box = full size; sphere: x = radius; capsule, cylinder, cone: x = radius, y = total height. */
  shape(
    entity: EntityId,
    kind: "box" | "sphere" | "capsule" | "cylinder" | "cone",
    position: Readonly<Vec3>,
    rotation: Readonly<Quat>,
    size: Readonly<Vec3>,
    bodyClass: DebugBodyClass,
    sensor: boolean,
    oneWay: boolean,
  ): void;
  /** debugRender segments of convex hulls, trimeshes and heightfields. */
  line(
    from: Readonly<Vec3>,
    to: Readonly<Vec3>,
    bodyClass: DebugBodyClass,
    sensor: boolean,
    oneWay: boolean,
  ): void;
  /** One solver contact point of an awake pair. */
  contact(point: Readonly<Vec3>): void;
}

/** Mutable counters behind PhysicsWorld.stats (droppedEvents is kept by the step System). */
export interface BackendStats {
  bodies: number;
  awakeBodies: number;
  colliders: number;
  characters: number;
  joints: number;
  /** Rapier backend: measured around world.step (§4.5 exception); fake: 0. */
  stepMs: number;
  steps: number;
}

/** The seam the physics Systems and the `physics` Resource use; Rapier or the in-memory fake behind it. */
export interface PhysicsBackend {
  readonly ready: boolean;
  /**
   * Called once by the Plugin's load, right after the factory resolved: the ECS World (Resources
   * `floatingOrigin`, `perspective`, `physics`; liveness of joint targets) and the Plugin logger.
   */
  attach(world: World, log: Logger): void;
  /** The backend-independent bookkeeping of an Entity's slot (writeback, teleport), if any. */
  record(entity: EntityId): SlotRecord | undefined;
  /** Cached world-up top of a one-way collider (origin-relative), NaN when not one-way (KCC predicate, P6). */
  oneWayTop(collider: number): number;
  /** Bodies: create/update/remove from Component data (P1). Removal records synthesized exits. */
  syncEntity(entity: Entity): void;
  removeEntity(entity: EntityId, alive: boolean): void;
  /** Driven bodies: target pose for this Tick (P1 applies the velocities in step()). */
  setDrivenTarget(entity: EntityId, position: Readonly<Vec3>, rotation: Readonly<Quat>): void;
  /** Previous and current target pose of a driven body (for carry); false when the Entity is not driven. */
  readDrivenPoses(entity: EntityId, c0: Vec3, q0: Quat, c1: Vec3, q1: Quat): boolean;
  /**
   * Called once after every entity was synced (physics.sync, settle), before setDrivenTarget and the
   * character moves: brings the colliders of bodies moved outside a step (teleport, Floating Origin
   * shift) to their new pose, then refreshes the cached tops of every one-way collider from the
   * pose Rapier holds (§6.2).
   */
  refreshOneWayTops(): void;
  /** Characters (P2 implements it on Rapier in rapier_character.ts, on the fake in fake_character.ts). */
  moveCharacter(request: CharacterMoveRequest, out: CharacterMoveResult): void;
  setCharacterNextPosition(entity: EntityId, position: Readonly<Vec3>): void;
  /** Queued in call order, applied at the start of step(). */
  queueImpulse(entity: EntityId, impulse: Readonly<Vec3>): void;
  queueVelocity(entity: EntityId, velocity: Readonly<Vec3>): void;
  /** Both go through the one stepRapier(): world.step(eventQueue, hooks) (§4.11). */
  step(): void;
  settle(): void;
  reset(): void;
  /**
   * Since M13 (§8.4): freeze a dynamic body (asleep, every axis locked, velocities zeroed) or
   * unfreeze it (its Axis Locks restored, woken). False when the Entity has no dynamic body.
   */
  setFrozen(entity: EntityId, frozen: boolean): boolean;
  /** Translate every body and static collider by `delta` (Floating Origin, §7.2). */
  shiftOrigin(delta: Readonly<Vec3>): void;
  /** false when asleep. */
  readBody(
    entity: EntityId,
    outPosition: Vec3,
    outRotation: Quat,
    outVelocity: Vec3,
    outAngular: Vec3,
  ): boolean;
  /** Queries; `direction` is unit length, `mask` comes from collision_layers.ts (cached by content). */
  castRay(
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    maxDistance: number,
    mask: number,
    exclude: EntityId | null,
    includeSensors: boolean,
    out: BackendHit,
  ): boolean;
  castShape(
    shape: QueryShape,
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    maxDistance: number,
    mask: number,
    exclude: EntityId | null,
    includeSensors: boolean,
    out: BackendHit,
  ): boolean;
  /** Writes Entities into `out` (cleared first, ascending id, each once); returns the count. */
  overlap(
    shape: QueryShape,
    position: Readonly<Vec3>,
    mask: number,
    exclude: EntityId | null,
    includeSensors: boolean,
    out: EntityId[],
  ): number;
  readonly events: PhysicsEventBuffers;
  readonly stats: BackendStats;
  /** Debug view only (§6.6); at most `maxContacts` contact() calls. */
  visitDebug(visitor: DebugVisitor, maxContacts: number): void;
  /**
   * Failure recovery (§7.5): drop every slot without touching Rapier (the World is poisoned),
   * synthesize "disabled" exits for every active pair and create a fresh World. The caller rebuilds
   * the slots from Component data and settles.
   */
  recover(): void;
  /** Frees every Rapier object (Plugin disposer). */
  dispose(): void;
}

/** Creates a ready backend (load_rapier + World for Rapier). Rejects with TAE6002 when Rapier fails to load. */
export type PhysicsBackendFactory = (
  options: ResolvedPhysicsOptions,
  fixedDelta: number,
) => Promise<PhysicsBackend>;
