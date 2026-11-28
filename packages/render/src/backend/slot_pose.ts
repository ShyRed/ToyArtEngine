/**
 * The visual pose of a drawn Entity (M03 contract §10.2, §11.2): the interpolated transform, then
 * `mesh.offset`, then `feelPose`, composed into one position, rotation and scale. Pure and
 * allocation-free; `render_sync.ts` writes the result to the three.js object.
 *
 * With `R = transform.rotation · offset.rotation`, base scale `B = transform.scale · size ·
 * offset.scale`, the feel rotation `Rf`, feel scale `Sf` and the pivot `P` (the bottom of the
 * base box, `(0, −B.y / 2, 0)`, or the center), the feel layer scales and turns about `P`:
 *
 *   position = transform.position + transform.rotation · (offset.position + feel.position)
 *              + R · (P − Rf · (Sf ⊙ P))
 *   rotation = R · Rf
 *   scale    = B ⊙ Sf
 *
 * so a squash with pivot "base" keeps the feet on the ground.
 *
 * @module
 */

import { type Quat, quat, type Vec3, vec3 } from "@toyart/core";
import {
  CURRENT,
  FEEL_PIVOT,
  FEEL_POSITION,
  FEEL_ROTATION,
  FEEL_SCALE,
  mix,
  OFFSET_POSITION,
  OFFSET_ROTATION,
  OFFSET_SCALE,
  POSITION,
  PREVIOUS,
  readQuat,
  ROTATION,
  SCALE,
} from "./mesh_snapshot.ts";

/** A composed visual pose (World Position, rotation, scale). */
export interface SlotPose {
  readonly position: Vec3;
  readonly rotation: Quat;
  readonly scale: Vec3;
  /** World Y of the bottom of the posed box (upright approximation, for blob shadows). */
  baseY: number;
}

/** A pose to reuse across Frames. */
export function createSlotPose(): SlotPose {
  return {
    position: vec3.create(),
    rotation: quat.identity(),
    scale: vec3.create(1, 1, 1),
    baseY: 0,
  };
}

const previousRotation: Quat = quat.identity();
const currentRotation: Quat = quat.identity();
const transformRotation: Quat = quat.identity();
const offsetRotation: Quat = quat.identity();
const feelRotation: Quat = quat.identity();
const objectRotation: Quat = quat.identity();
const localOffset: Vec3 = vec3.create();
const pivot: Vec3 = vec3.create();
const pivotMoved: Vec3 = vec3.create();

/**
 * Composes the pose at interpolation `t` from a slot snapshot and the mesh size. Writes the
 * interpolated transform position (without offsets) into `world` and the visual pose into `out`.
 */
export function composeSlotPose(
  snapshot: Float64Array,
  t: number,
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  world: Vec3,
  out: SlotPose,
): SlotPose {
  world.x = mix(snapshot, POSITION, t);
  world.y = mix(snapshot, POSITION + 1, t);
  world.z = mix(snapshot, POSITION + 2, t);
  readQuat(previousRotation, snapshot, PREVIOUS + ROTATION);
  readQuat(currentRotation, snapshot, CURRENT + ROTATION);
  quat.slerp(transformRotation, previousRotation, currentRotation, t);
  quat.fromEulerDeg(
    offsetRotation,
    mix(snapshot, OFFSET_ROTATION, t),
    mix(snapshot, OFFSET_ROTATION + 1, t),
    mix(snapshot, OFFSET_ROTATION + 2, t),
  );
  quat.multiply(objectRotation, transformRotation, offsetRotation);
  quat.fromEulerDeg(
    feelRotation,
    mix(snapshot, FEEL_ROTATION, t),
    mix(snapshot, FEEL_ROTATION + 1, t),
    mix(snapshot, FEEL_ROTATION + 2, t),
  );

  const baseX = mix(snapshot, SCALE, t) * sizeX * mix(snapshot, OFFSET_SCALE, t);
  const baseY = mix(snapshot, SCALE + 1, t) * sizeY * mix(snapshot, OFFSET_SCALE + 1, t);
  const baseZ = mix(snapshot, SCALE + 2, t) * sizeZ * mix(snapshot, OFFSET_SCALE + 2, t);
  const feelX = mix(snapshot, FEEL_SCALE, t);
  const feelY = mix(snapshot, FEEL_SCALE + 1, t);
  const feelZ = mix(snapshot, FEEL_SCALE + 2, t);

  // Offsets in the Entity's frame: offset.position + feel.position, rotated by the transform.
  vec3.set(
    localOffset,
    mix(snapshot, OFFSET_POSITION, t) + mix(snapshot, FEEL_POSITION, t),
    mix(snapshot, OFFSET_POSITION + 1, t) + mix(snapshot, FEEL_POSITION + 1, t),
    mix(snapshot, OFFSET_POSITION + 2, t) + mix(snapshot, FEEL_POSITION + 2, t),
  );
  vec3.applyQuat(localOffset, localOffset, transformRotation);
  vec3.add(out.position, world, localOffset);

  // Feel scale and rotation about the pivot: R · (P − Rf · (Sf ⊙ P)).
  const center = snapshot[CURRENT + FEEL_PIVOT] === 1;
  vec3.set(pivot, 0, center ? 0 : -0.5 * baseY, 0);
  vec3.set(pivotMoved, 0, pivot.y * feelY, 0);
  vec3.applyQuat(pivotMoved, pivotMoved, feelRotation);
  vec3.sub(pivotMoved, pivot, pivotMoved);
  vec3.applyQuat(pivotMoved, pivotMoved, objectRotation);
  vec3.add(out.position, out.position, pivotMoved);

  quat.multiply(out.rotation, objectRotation, feelRotation);
  vec3.set(out.scale, baseX * feelX, baseY * feelY, baseZ * feelZ);
  out.baseY = out.position.y - 0.5 * Math.abs(out.scale.y);
  return out;
}
