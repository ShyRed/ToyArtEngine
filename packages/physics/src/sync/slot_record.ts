/**
 * The backend-independent part of a physics slot (M02 contract §4.3, §4.7): what kind of body an
 * Entity got, the values physics last wrote or applied (external-write detection), its effective
 * Axis Locks and lane. The Rapier backend and the fake backend both extend {@link SlotRecord}, so
 * external-write detection and writeback are the same code on both (and both are gated by
 * PERF-05 through the fake).
 *
 * @module
 */

import type { ComponentTypes, Entity, EntityId, Quat, Vec3 } from "@toyart/core";
import { type AxisFlags, noAxisFlags } from "./axis_locks.ts";
import { ColliderSnapshot, RigidBodySnapshot } from "./snapshots.ts";
import { ControllerSnapshot } from "./controller_snapshot.ts";
import { JointSnapshot } from "./joint_snapshot.ts";
// The physics Components' ComponentTypes augmentations (Entity fields read below).
import type {} from "../components/rigid_body.ts";
import type {} from "../components/collider.ts";
import type {} from "../components/joint.ts";
import type {} from "../components/character_controller.ts";
import { FloatQuat, FloatVec3 } from "./float_vectors.ts";

/** What physics built for an Entity (§4.6). "refused": nothing, after a logged problem. */
export type SlotKind =
  | "static"
  | "dynamic"
  | "fixed"
  | "kinematicPosition"
  | "kinematicVelocity"
  | "character"
  | "refused";

/**
 * What the Components of an Entity ask physics to build (§4.6): nothing, a static collider, a body
 * of a rigidBody kind, a Character Controller, or nothing because characterController is combined
 * with rigidBody or collider (TAE6105).
 */
export type DesiredKind =
  | "none"
  | "conflict"
  | "static"
  | "character"
  | ComponentTypes["rigidBody"]["kind"];

/** The kind of slot an Entity's Components ask for (needs `transform`). */
export function desiredSlotKind(entity: Entity): DesiredKind {
  if (entity.transform === undefined) return "none";
  const character = entity.characterController !== undefined;
  if (character && (entity.rigidBody !== undefined || entity.collider !== undefined)) {
    return "conflict";
  }
  if (character) return "character";
  if (entity.rigidBody !== undefined) return entity.rigidBody.kind;
  if (entity.collider !== undefined) return "static";
  return "none";
}

/** The `mesh` fields auto-fit reads, by name only (physics never imports render, §13). */
export interface MeshLike {
  readonly shape: string;
  readonly size: Readonly<Vec3>;
  readonly cornerRadius?: number;
}

/** The mesh of an Entity, read structurally. */
export function meshOf(entity: object): MeshLike | undefined {
  return (entity as { mesh?: MeshLike }).mesh;
}

/** Bookkeeping shared by every backend slot. */
export class SlotRecord {
  readonly entity: EntityId;
  kind: SlotKind = "refused";
  /** Last value physics wrote to or applied from `transform` / velocities (World units, deg/s). */
  readonly knownPosition: Vec3 = new FloatVec3();
  readonly knownRotation: Quat = new FloatQuat();
  readonly knownVelocity: Vec3 = new FloatVec3();
  readonly knownAngular: Vec3 = new FloatVec3();
  /** Effective Axis Locks (§4.3); characters lock only translation Z. */
  readonly lockTranslation: AxisFlags = noAxisFlags();
  readonly lockRotation: AxisFlags = noAxisFlags();
  /** World Position z of the lane while translation Z is locked. */
  lane = 0;
  /** `perspective.version` the locks were computed for. */
  locksVersion = -1;
  /** Frozen by `freezeBody` (M13 §8.4): asleep and locked until unfrozen. */
  frozen = false;
  /** Set by teleport(): the next sync moves the body without driving it there. */
  teleportPending = false;
  /** Why the slot is "refused" (a logged TAE code), so the problem is logged once per change. */
  refusal = "";
  /** What the slot was built from (compared every Tick, §4.7). */
  builtDesired: DesiredKind = "none";
  builtParent = false;
  readonly bodySnapshot = new RigidBodySnapshot();
  readonly colliderSnapshot = new ColliderSnapshot();
  readonly controllerSnapshot = new ControllerSnapshot();
  readonly jointSnapshot = new JointSnapshot();

  constructor(entity: EntityId) {
    this.entity = entity;
  }

  /** Record the Component values the slot is (re)built from; clears the refusal. */
  captureBuildInputs(entity: Entity, desired: DesiredKind): void {
    this.builtDesired = desired;
    this.builtParent = entity.parent !== undefined;
    this.refusal = "";
    this.kind = "refused";
    if (entity.rigidBody !== undefined) this.bodySnapshot.capture(entity.rigidBody);
    if (entity.collider !== undefined && entity.transform !== undefined) {
      this.colliderSnapshot.capture(entity.collider, meshOf(entity), entity.transform.scale);
    } else {
      this.colliderSnapshot.present = false;
    }
    if (entity.characterController !== undefined) {
      this.controllerSnapshot.capture(entity.characterController);
    }
  }

  /**
   * Does the Entity need a rebuild (§4.7): another desired kind, a parent added to or removed from
   * a body, a collider added, removed or structurally changed (shape, offset, scale, layer, sensor,
   * oneWay, auto-fit mesh), or a capsule change (height, radius, layer)?
   */
  needsRebuild(entity: Entity, desired: DesiredKind): boolean {
    if (desired !== this.builtDesired) return true;
    if (entity.rigidBody !== undefined && (entity.parent !== undefined) !== this.builtParent) {
      return true;
    }
    const collider = entity.collider;
    if ((collider !== undefined) !== this.colliderSnapshot.present) return true;
    if (
      collider !== undefined && entity.transform !== undefined &&
      this.colliderSnapshot.structureDiffers(collider, meshOf(entity), entity.transform.scale)
    ) return true;
    const controller = entity.characterController;
    return controller !== undefined && this.controllerSnapshot.structureDiffers(controller);
  }

  /** Remember the transform physics now knows about. */
  knowTransform(position: Readonly<Vec3>, rotation: Readonly<Quat>): void {
    this.knownPosition.x = position.x;
    this.knownPosition.y = position.y;
    this.knownPosition.z = position.z;
    this.knownRotation.x = rotation.x;
    this.knownRotation.y = rotation.y;
    this.knownRotation.z = rotation.z;
    this.knownRotation.w = rotation.w;
  }

  /** Remember the velocities physics now knows about. */
  knowVelocities(velocity: Readonly<Vec3>, angular: Readonly<Vec3>): void {
    this.knownVelocity.x = velocity.x;
    this.knownVelocity.y = velocity.y;
    this.knownVelocity.z = velocity.z;
    this.knownAngular.x = angular.x;
    this.knownAngular.y = angular.y;
    this.knownAngular.z = angular.z;
  }

  /** Was `transform` written by someone else since physics last wrote or applied it? (`!==` per number) */
  transformChanged(transform: Readonly<ComponentTypes["transform"]>): boolean {
    const p = transform.position;
    const r = transform.rotation;
    const kp = this.knownPosition;
    const kr = this.knownRotation;
    return p.x !== kp.x || p.y !== kp.y || p.z !== kp.z || r.x !== kr.x || r.y !== kr.y ||
      r.z !== kr.z || r.w !== kr.w;
  }

  /** Were the rigidBody velocities written by someone else? */
  velocityChanged(body: Readonly<ComponentTypes["rigidBody"]>): boolean {
    const v = body.velocity;
    const w = body.angularVelocity;
    const kv = this.knownVelocity;
    const kw = this.knownAngular;
    return v.x !== kv.x || v.y !== kv.y || v.z !== kv.z || w.x !== kw.x || w.y !== kw.y ||
      w.z !== kw.z;
  }
}
