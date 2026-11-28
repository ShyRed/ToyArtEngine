/**
 * Placement of one Paper Cutout per Frame (REN-14, §9.1, §11.2): the interpolated transform, the
 * spawn-time camera facing and the interpolated `feelPose` (cutout wobble, pop-in, flip, ...).
 * Pure and allocation-free.
 *
 * Snapshot layout per cutout (float64, previous at 0, current at {@link POSE_STATE}): transform
 * position (3), rotation (4), scale (3), then feelPose position (3), rotationDeg (3), scale (3).
 *
 * Composition: `rotation = transformRotation · facing · euler(feelPose.rotationDeg)`,
 * `scale = transformScale · feelPose.scale`, `position = transformPosition + feelPose.position`
 * (plus, for pivot `center`, the offset that keeps the card's middle in place while it scales).
 *
 * @module
 */

import { type Quat, quat, type Vec3, vec3 } from "@toyart/core";

/** Floats of one snapshot state. */
export const POSE_STATE = 19;
const POSITION = 0;
const ROTATION = 3;
const SCALE = 7;
const FEEL_POSITION = 10;
const FEEL_ROTATION = 13;
const FEEL_SCALE = 16;

/** What a snapshot reads from the Entity. */
export interface PoseSource {
  readonly transform: {
    readonly position: Readonly<Vec3>;
    readonly rotation: Readonly<Quat>;
    readonly scale: Readonly<Vec3>;
  };
  /** animation's derived pose, read by Component name (render never imports animation, U10). */
  readonly feelPose?: {
    readonly position: Readonly<Vec3>;
    readonly rotationDeg: Readonly<Vec3>;
    readonly scale: Readonly<Vec3>;
    readonly pivot: string;
  };
}

/** The composed placement (written in place). */
export interface CutoutPlacement {
  readonly position: Vec3;
  readonly rotation: Quat;
  readonly scale: Vec3;
}

/** Writes the Entity's live state into the snapshot at `base` (0 = previous, POSE_STATE = current). */
export function writePose(snapshot: Float64Array, base: number, source: PoseSource): void {
  const { position, rotation, scale } = source.transform;
  snapshot[base + POSITION] = position.x;
  snapshot[base + POSITION + 1] = position.y;
  snapshot[base + POSITION + 2] = position.z;
  snapshot[base + ROTATION] = rotation.x;
  snapshot[base + ROTATION + 1] = rotation.y;
  snapshot[base + ROTATION + 2] = rotation.z;
  snapshot[base + ROTATION + 3] = rotation.w;
  snapshot[base + SCALE] = scale.x;
  snapshot[base + SCALE + 1] = scale.y;
  snapshot[base + SCALE + 2] = scale.z;
  const feel = source.feelPose;
  snapshot[base + FEEL_POSITION] = feel?.position.x ?? 0;
  snapshot[base + FEEL_POSITION + 1] = feel?.position.y ?? 0;
  snapshot[base + FEEL_POSITION + 2] = feel?.position.z ?? 0;
  snapshot[base + FEEL_ROTATION] = feel?.rotationDeg.x ?? 0;
  snapshot[base + FEEL_ROTATION + 1] = feel?.rotationDeg.y ?? 0;
  snapshot[base + FEEL_ROTATION + 2] = feel?.rotationDeg.z ?? 0;
  snapshot[base + FEEL_SCALE] = feel?.scale.x ?? 1;
  snapshot[base + FEEL_SCALE + 1] = feel?.scale.y ?? 1;
  snapshot[base + FEEL_SCALE + 2] = feel?.scale.z ?? 1;
}

/** True when the live state equals the current snapshot (no write since the last Tick). */
export function poseUnchanged(snapshot: Float64Array, source: PoseSource): boolean {
  const scratch = scratchState;
  writePose(scratch, 0, source);
  for (let index = 0; index < POSE_STATE; index++) {
    if (scratch[index] !== snapshot[POSE_STATE + index]) return false;
  }
  return true;
}

const scratchState = new Float64Array(POSE_STATE);
const previousRotation: Quat = quat.identity();
const currentRotation: Quat = quat.identity();
const feelRotation: Quat = quat.identity();
const pivotOffset: Vec3 = vec3.create();

/**
 * Composes the placement at interpolation `alpha` (see the module doc). `centerHeight` is half the
 * card's height (pivot `center`), `facing` the spawn-time camera facing.
 */
export function composePlacement(
  snapshot: Float64Array,
  alpha: number,
  facing: Readonly<Quat>,
  centerPivot: boolean,
  centerHeight: number,
  out: CutoutPlacement,
): CutoutPlacement {
  readQuat(previousRotation, snapshot, ROTATION);
  readQuat(currentRotation, snapshot, POSE_STATE + ROTATION);
  quat.slerp(out.rotation, previousRotation, currentRotation, alpha);
  quat.multiply(out.rotation, out.rotation, facing);
  quat.fromEulerDeg(
    feelRotation,
    mixAt(snapshot, FEEL_ROTATION, alpha),
    mixAt(snapshot, FEEL_ROTATION + 1, alpha),
    mixAt(snapshot, FEEL_ROTATION + 2, alpha),
  );
  quat.multiply(out.rotation, out.rotation, feelRotation);
  const feelScaleY = mixAt(snapshot, FEEL_SCALE + 1, alpha);
  vec3.set(
    out.scale,
    mixAt(snapshot, SCALE, alpha) * mixAt(snapshot, FEEL_SCALE, alpha),
    mixAt(snapshot, SCALE + 1, alpha) * feelScaleY,
    mixAt(snapshot, SCALE + 2, alpha) * mixAt(snapshot, FEEL_SCALE + 2, alpha),
  );
  vec3.set(
    out.position,
    mixAt(snapshot, POSITION, alpha) + mixAt(snapshot, FEEL_POSITION, alpha),
    mixAt(snapshot, POSITION + 1, alpha) + mixAt(snapshot, FEEL_POSITION + 1, alpha),
    mixAt(snapshot, POSITION + 2, alpha) + mixAt(snapshot, FEEL_POSITION + 2, alpha),
  );
  if (centerPivot) {
    vec3.set(
      pivotOffset,
      0,
      centerHeight * mixAt(snapshot, SCALE + 1, alpha) * (1 - feelScaleY),
      0,
    );
    vec3.applyQuat(pivotOffset, pivotOffset, out.rotation);
    vec3.add(out.position, out.position, pivotOffset);
  }
  return out;
}

/** One snapshot value between the previous and the current Tick. */
function mixAt(snapshot: Float64Array, offset: number, alpha: number): number {
  const previous = snapshot[offset];
  return previous + (snapshot[POSE_STATE + offset] - previous) * alpha;
}

function readQuat(out: Quat, snapshot: Float64Array, offset: number): void {
  out.x = snapshot[offset];
  out.y = snapshot[offset + 1];
  out.z = snapshot[offset + 2];
  out.w = snapshot[offset + 3];
}
