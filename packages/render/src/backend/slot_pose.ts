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
 * The pivot points come from a {@link SlotPivot} in object units before `B`: a `mesh` box uses
 * {@link BOX_PIVOT}; a glTF model (M04 §12.1, drawn at native size, so `size` = 1) uses its bounds:
 * base = the model's floor under the bounds center, center = the bounds center. Stop-motion
 * Entities (ANI-08, M04 §12.6) show `feelPose` without interpolation: `feelT` is then 1 while the
 * transform keeps `t`.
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
  /** Since M21 (§8.2): the interpolated feel pose scale alone (blob squash). */
  readonly feelScale: Vec3;
}

/** The feel pivots and the bottom of a drawn object, in object units before the base scale. */
export interface SlotPivot {
  readonly baseX: number;
  readonly baseY: number;
  readonly baseZ: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly centerZ: number;
  /** Object-space height of the bottom (blob shadow height). */
  readonly bottomY: number;
}

/** The pivots of a unit box (`mesh` Entities). */
export const BOX_PIVOT: SlotPivot = {
  baseX: 0,
  baseY: -0.5,
  baseZ: 0,
  centerX: 0,
  centerY: 0,
  centerZ: 0,
  bottomY: -0.5,
};

/** A pose to reuse across Frames. */
export function createSlotPose(): SlotPose {
  return {
    position: vec3.create(),
    rotation: quat.identity(),
    scale: vec3.create(1, 1, 1),
    baseY: 0,
    feelScale: vec3.create(1, 1, 1),
  };
}

const previousRotation: Quat = quat.identity();
const currentRotation: Quat = quat.identity();
const transformRotation: Quat = quat.identity();
const offsetRotation: Quat = quat.identity();
const feelRotation: Quat = quat.identity();
const objectRotation: Quat = quat.identity();
const localOffset: Vec3 = vec3.create();
const pivotPoint: Vec3 = vec3.create();
const pivotMoved: Vec3 = vec3.create();

/**
 * Composes the pose at interpolation `t` from a slot snapshot and the mesh size. Writes the
 * interpolated transform position (without offsets) into `world` and the visual pose into `out`.
 * `pivot` places the feel pivots (default: the unit box); `feelT` interpolates `feelPose`
 * (default `t`; 1 for stepped Entities).
 */
export function composeSlotPose(
  snapshot: Float64Array,
  t: number,
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  world: Vec3,
  out: SlotPose,
  pivot: SlotPivot = BOX_PIVOT,
  feelT: number = t,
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
    mix(snapshot, FEEL_ROTATION, feelT),
    mix(snapshot, FEEL_ROTATION + 1, feelT),
    mix(snapshot, FEEL_ROTATION + 2, feelT),
  );

  const baseX = mix(snapshot, SCALE, t) * sizeX * mix(snapshot, OFFSET_SCALE, t);
  const baseY = mix(snapshot, SCALE + 1, t) * sizeY * mix(snapshot, OFFSET_SCALE + 1, t);
  const baseZ = mix(snapshot, SCALE + 2, t) * sizeZ * mix(snapshot, OFFSET_SCALE + 2, t);
  const feelX = mix(snapshot, FEEL_SCALE, feelT);
  const feelY = mix(snapshot, FEEL_SCALE + 1, feelT);
  const feelZ = mix(snapshot, FEEL_SCALE + 2, feelT);

  // Offsets in the Entity's frame: offset.position + feel.position, rotated by the transform.
  vec3.set(
    localOffset,
    mix(snapshot, OFFSET_POSITION, t) + mix(snapshot, FEEL_POSITION, feelT),
    mix(snapshot, OFFSET_POSITION + 1, t) + mix(snapshot, FEEL_POSITION + 1, feelT),
    mix(snapshot, OFFSET_POSITION + 2, t) + mix(snapshot, FEEL_POSITION + 2, feelT),
  );
  vec3.applyQuat(localOffset, localOffset, transformRotation);
  vec3.add(out.position, world, localOffset);

  // Feel scale and rotation about the pivot: R · (P − Rf · (Sf ⊙ P)).
  const center = snapshot[CURRENT + FEEL_PIVOT] === 1;
  vec3.set(
    pivotPoint,
    (center ? pivot.centerX : pivot.baseX) * baseX,
    (center ? pivot.centerY : pivot.baseY) * baseY,
    (center ? pivot.centerZ : pivot.baseZ) * baseZ,
  );
  vec3.set(pivotMoved, pivotPoint.x * feelX, pivotPoint.y * feelY, pivotPoint.z * feelZ);
  vec3.applyQuat(pivotMoved, pivotMoved, feelRotation);
  vec3.sub(pivotMoved, pivotPoint, pivotMoved);
  vec3.applyQuat(pivotMoved, pivotMoved, objectRotation);
  vec3.add(out.position, out.position, pivotMoved);

  quat.multiply(out.rotation, objectRotation, feelRotation);
  vec3.set(out.scale, baseX * feelX, baseY * feelY, baseZ * feelZ);
  vec3.set(out.feelScale, feelX, feelY, feelZ);
  out.baseY = out.position.y + pivot.bottomY * Math.abs(out.scale.y);
  return out;
}
