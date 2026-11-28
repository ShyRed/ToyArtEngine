/**
 * Writeback (M02 contract §4.3, §4.9, §7.1): Rapier poses and velocities into Component data, in
 * `physics.writeback` and at the end of `settle()`. Awake dynamic and kinematicVelocity bodies get
 * `transform` (unlocked axes only, invariant P5) and velocities; kinematicPosition bodies get their
 * derived velocities; characters get `transform.position` (unlocked axes) and `transform.rotation`
 * from `characterState.facingYawDeg`. Every written value is recorded on the slot, so a later
 * difference is an external write. Backend-independent and allocation-free.
 *
 * @module
 */

import { degToRad, type Quat, quat, radToDeg, type Vec3 } from "@toyart/core";
import type { PhysicsBackend } from "../backend/physics_backend.ts";
import type { PhysicsQueries } from "./body_sync.ts";
import { toWorldPosition } from "./origin_convert.ts";
import type { AxisFlags } from "./axis_locks.ts";
import { FloatQuat, FloatVec3 } from "./float_vectors.ts";

const position: Vec3 = new FloatVec3();
const rotation: Quat = new FloatQuat();
const velocity: Vec3 = new FloatVec3();
const angular: Vec3 = new FloatVec3();
const world: Vec3 = new FloatVec3();

/** Write every body and character back (query order). */
export function writeBackAll(
  queries: PhysicsQueries,
  backend: PhysicsBackend,
  origin: Readonly<Vec3>,
): void {
  const bodies = queries.bodies.entities;
  for (let i = 0; i < bodies.length; i++) {
    const entity = bodies[i];
    const record = backend.record(entity.id);
    if (record === undefined) continue;
    const kind = record.kind;
    if (kind !== "dynamic" && kind !== "kinematicVelocity" && kind !== "kinematicPosition") {
      continue;
    }
    if (!backend.readBody(entity.id, position, rotation, velocity, angular)) continue;
    const body = entity.rigidBody;
    const transform = entity.transform;
    if (kind !== "kinematicPosition") {
      toWorldPosition(world, position, origin);
      writeUnlocked(transform.position, world, record.lockTranslation);
      writeQuat(transform.rotation, rotation);
      record.knowTransform(transform.position, transform.rotation);
    }
    body.velocity.x = record.lockTranslation.x ? 0 : velocity.x;
    body.velocity.y = record.lockTranslation.y ? 0 : velocity.y;
    body.velocity.z = record.lockTranslation.z ? 0 : velocity.z;
    body.angularVelocity.x = record.lockRotation.x ? 0 : radToDeg(angular.x);
    body.angularVelocity.y = record.lockRotation.y ? 0 : radToDeg(angular.y);
    body.angularVelocity.z = record.lockRotation.z ? 0 : radToDeg(angular.z);
    record.knowVelocities(body.velocity, body.angularVelocity);
  }
  const characters = queries.characters.entities;
  for (let i = 0; i < characters.length; i++) {
    const entity = characters[i];
    const record = backend.record(entity.id);
    if (record === undefined || record.kind !== "character") continue;
    if (!backend.readBody(entity.id, position, rotation, velocity, angular)) continue;
    const transform = entity.transform;
    toWorldPosition(world, position, origin);
    writeUnlocked(transform.position, world, record.lockTranslation);
    const state = entity.characterState;
    if (state !== undefined) quat.fromYaw(transform.rotation, degToRad(state.facingYawDeg));
    record.knowTransform(transform.position, transform.rotation);
  }
}

/**
 * Copy the unlocked axes of `from` into `out` (a locked axis keeps its exact float64 value).
 * Unchanged components are not written: a write into Component data may allocate a heap number
 * (shared object shapes), and resting bodies would pay it every Tick (PERF-05).
 */
function writeUnlocked(out: Vec3, from: Readonly<Vec3>, locks: Readonly<AxisFlags>): void {
  if (!locks.x && out.x !== from.x) out.x = from.x;
  if (!locks.y && out.y !== from.y) out.y = from.y;
  if (!locks.z && out.z !== from.z) out.z = from.z;
}

/** Copy a rotation, writing only the components that changed (see {@link writeUnlocked}). */
function writeQuat(out: Quat, from: Readonly<Quat>): void {
  if (out.x !== from.x) out.x = from.x;
  if (out.y !== from.y) out.y = from.y;
  if (out.z !== from.z) out.z = from.z;
  if (out.w !== from.w) out.w = from.w;
}
