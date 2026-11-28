/**
 * What every feel layer of `animation.feel` shares (M03 contract §10.3): the Tick being evaluated
 * (`FeelFrame`), the layer shape (`FeelLayer`) and small motion helpers.
 *
 * Allocation-free by construction (U11). V8 boxes a number passed to or returned from a call it
 * does not inline, and it does not inline calls on rarely taken branches. So the feel code keeps
 * three rules:
 *
 * 1. A layer is an `applies` / `run` pair: `animation.feel` calls `run` only when `applies` said
 *    yes, so inside `run` every curve call runs on every call of `run`.
 * 2. Curves and helpers never call another function inside a data-dependent branch: they compute
 *    the candidates and select with conditionals on values.
 * 3. Holders of numbers written per Tick are class instances (`feel_scratch.ts`).
 *
 * @module
 */

import type { ComponentTypes, Entity, Quat, Vec3, World } from "@toyart/core";
import type { FeelPoseAccumulator } from "./feel_pose_accumulator.ts";
import type { FEEL_LAYER_NAMES } from "./feel_pose_hooks.ts";
import { createFeelProfile, type FeelProfile } from "./feel_profile.ts";
import { Vec3Scratch } from "./feel_scratch.ts";

/**
 * The Tick being evaluated, shared by every layer (one per World, updated in place each Tick; a
 * class, so writing its numbers never allocates).
 */
export class FeelFrame {
  /** `E = exaggeration · motionScale`. */
  strength = 0;
  /** Tick being simulated. */
  tick = 0;
  /** Fixed delta (s). */
  dt = 0;
  /** Tick time `tick · dt` (s). */
  t = 0;
  /** The profile of this Tick (refreshed from the Style Vector; Diorama's until then). */
  readonly profile: FeelProfile = createFeelProfile();
}

/** The feel Components a layer can read (FEEL_COMPONENT_NAMES without feelPose). */
export type FeelLayerComponent = typeof FEEL_LAYER_NAMES[number];

/**
 * One feel layer: one feel Component (or one state of it) composed into the pose. `animation.feel`
 * looks the Component up once per Entity and hands its data to both functions.
 */
export interface FeelLayer<K extends FeelLayerComponent> {
  /** The Component the layer reads; Entities without it are skipped. */
  readonly component: K;
  /** True when the layer has something to add this Tick. Pure, allocation-free. */
  applies(data: Readonly<ComponentTypes[K]>, frame: FeelFrame): boolean;
  /** Advances the layer's state fields by one Tick and adds to `pose`. Called only after `applies`. */
  run(
    world: World,
    entity: Entity,
    data: ComponentTypes[K],
    frame: FeelFrame,
    pose: FeelPoseAccumulator,
  ): void;
}

/** A feel layer of any feel Component. */
export type AnyFeelLayer = { [K in FeelLayerComponent]: FeelLayer<K> }[FeelLayerComponent];

/**
 * A move longer than this in one Tick (m) is a teleport (respawn, Level setup): the layer resets
 * its velocity state instead of reacting to a 100+ m/s jump.
 */
export const TELEPORT_DISTANCE_M = 2;

const ORIGIN: Readonly<Vec3> = Object.freeze({ x: 0, y: 0, z: 0 });
const IDENTITY: Readonly<Quat> = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

/** Velocity of the last {@link measureMotion} (m/s). */
export const measuredVelocity: Vec3Scratch = new Vec3Scratch();
/** Acceleration of the last {@link measureMotion} (m/s²). */
export const measuredAcceleration: Vec3Scratch = new Vec3Scratch();

/** Position of an Entity (origin without `transform`). */
export function positionOf(entity: Entity): Readonly<Vec3> {
  return entity.transform?.position ?? ORIGIN;
}

/** Rotation of an Entity (identity without `transform`). */
export function rotationOf(entity: Entity): Readonly<Quat> {
  return entity.transform?.rotation ?? IDENTITY;
}

/**
 * Sets {@link measuredVelocity} and {@link measuredAcceleration} from the move `last → position`
 * and the last velocity, then stores the new position and velocity. A teleport reads as standing
 * still.
 */
export function measureMotion(
  position: Readonly<Vec3>,
  lastPosition: Vec3,
  lastVelocity: Vec3,
  frame: FeelFrame,
): void {
  const dt = frame.dt;
  const dx = position.x - lastPosition.x;
  const dy = position.y - lastPosition.y;
  const dz = position.z - lastPosition.z;
  const still = dx * dx + dy * dy + dz * dz > TELEPORT_DISTANCE_M * TELEPORT_DISTANCE_M;
  const velocity = measuredVelocity;
  const acceleration = measuredAcceleration;
  velocity.x = still ? 0 : dx / dt;
  velocity.y = still ? 0 : dy / dt;
  velocity.z = still ? 0 : dz / dt;
  acceleration.x = still ? 0 : (velocity.x - lastVelocity.x) / dt;
  acceleration.y = still ? 0 : (velocity.y - lastVelocity.y) / dt;
  acceleration.z = still ? 0 : (velocity.z - lastVelocity.z) / dt;
  lastPosition.x = position.x;
  lastPosition.y = position.y;
  lastPosition.z = position.z;
  lastVelocity.x = velocity.x;
  lastVelocity.y = velocity.y;
  lastVelocity.z = velocity.z;
}
