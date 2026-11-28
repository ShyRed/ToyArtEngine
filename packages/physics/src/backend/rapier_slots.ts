/**
 * The Rapier backend's slot: the only path to the Rapier objects of an Entity (M02 contract §4.7,
 * §0.1 "touching a removed object poisons the World"). Removing a slot deletes it from the maps
 * **first**, so hooks, the event drain and queries never resolve a removed object again.
 *
 * Also the seam to `rapier_character.ts` (stream P2): {@link RapierCharacterContext} is what the
 * backend hands the character move; it exposes the module, the World and slot lookups, nothing
 * else.
 *
 * @module
 */

import type { EntityId, Quat, Vec3 } from "@toyart/core";
import { SlotRecord } from "../sync/slot_record.ts";
import type {
  Collider,
  ImpulseJoint,
  KinematicCharacterController,
  RapierModule,
  RapierWorld,
  RigidBody,
} from "./rapier_types.ts";

/** How a built shape is drawn and how its one-way top is found (§6.2, §6.6). */
export type BuiltShapeKind =
  | "none"
  | "box"
  | "sphere"
  | "capsule"
  | "cylinder"
  | "cone"
  | "convexHull"
  | "trimesh"
  | "heightfield"
  | "compound";

/** One primitive of a built shape, in the collider's local frame (compound parts, or the shape itself). */
export interface ShapePart {
  kind: "box" | "sphere" | "capsule" | "cylinder" | "cone";
  /** box: full size; sphere: x = radius; capsule, cylinder, cone: x = radius, y = total height. */
  readonly size: Vec3;
  readonly position: Vec3;
  readonly rotation: Quat;
}

/** Everything physics keeps for one Entity on the Rapier side. */
export class RapierSlot extends SlotRecord {
  /** Index in the backend's dense slot list (per-Tick iteration without iterators). */
  listIndex = -1;
  body: RigidBody | null = null;
  collider: Collider | null = null;
  /** Character Controllers: own-movement KCC and carry KCC (§5.3, §6.1). */
  kcc: KinematicCharacterController | null = null;
  carryKcc: KinematicCharacterController | null = null;
  joint: ImpulseJoint | null = null;

  // Collider facts the hooks, the drain and the KCC predicate read (JS only, invariant P6).
  sensor = false;
  oneWay = false;
  /** World-up top of a one-way collider, origin-relative (NaN when not one-way). */
  oneWayTop = Number.NaN;
  contactEvents = false;
  /** Index of the collider's Collision Layer (-1 without collider). */
  layerIndex = -1;
  collisionGroups = 0;

  // Built shape (debug view, one-way tops).
  shapeKind: BuiltShapeKind = "none";
  parts: ShapePart[] = [];
  /** Local points of hulls, trimeshes and heightfields (x, y, z triples), scaled. */
  points: Float32Array | null = null;

  // Driven bodies (kinematicPosition / kinematicVelocity): origin-relative target poses.
  readonly target: Vec3 = { x: 0, y: 0, z: 0 };
  readonly targetRotation: Quat = { x: 0, y: 0, z: 0, w: 1 };
  readonly previousTarget: Vec3 = { x: 0, y: 0, z: 0 };
  readonly previousTargetRotation: Quat = { x: 0, y: 0, z: 0, w: 1 };

  // Character capsule (§5.3).
  characterHeight = 0;
  characterRadius = 0;

  // One-way cache of dynamic bodies, filled before each step (§6.2).
  cacheVy = 0;
  cacheBottom = 0;

  /** The joint problem last logged (TAE6401), so it is logged once per change. */
  jointRefusal = "";

  /**
   * Created with `rigidBody.startAsleep` and not pushed since: put back to sleep right after the
   * next step (see `resleepCreatedAsleep` in rapier_backend.ts).
   */
  sleepPending = false;
  /** Put back to sleep after its first step: `readBody` reports its pose once more anyway. */
  poseUnread = false;

  get driven(): boolean {
    return this.kind === "kinematicPosition" || this.kind === "kinematicVelocity";
  }

  get dynamic(): boolean {
    return this.kind === "dynamic";
  }

  get character(): boolean {
    return this.kind === "character";
  }
}

/** What `rapier_character.ts` (stream P2) gets from the backend for a character move. */
export interface RapierCharacterContext {
  readonly rapier: RapierModule;
  /** The current Rapier World (replaced by reset and rebuild: read it per call). */
  readonly world: RapierWorld;
  /** The slot of an Entity (characters have kcc, carryKcc, body and collider). */
  slotOf(entity: EntityId): RapierSlot | undefined;
  /** The slot owning a collider handle; undefined for removed or foreign handles. */
  slotOfCollider(handle: number): RapierSlot | undefined;
}
