/**
 * The float64 Tick snapshots render sync keeps per drawn Entity (§7.4, M03 §11.2): layout and pure
 * helpers. Allocation-free (invariant 5).
 *
 * Each slot keeps the previous and the current Tick, 29 values each: transform (10), the visual
 * offset (9: `mesh.offset`, or `model.offset` for glTF models, M04 §12.1) and `feelPose` (10:
 * position, rotationDeg, scale, pivot 0 = base / 1 = center). An Entity without `feelPose` stores
 * the identity pose, so its feel layer is a no-op.
 *
 * @module
 */

import type { Entity, EntityWith, Quat, Vec3 } from "@toyart/core";
import { feelPoseOf, type MeshEntity } from "./render_sync_types.ts";

// Snapshot layout: one state is 29 float64 values; previous at 0, current at STATE.
export const STATE = 29;
export const PREVIOUS = 0;
export const CURRENT = STATE;
export const POSITION = 0;
export const ROTATION = 3;
export const SCALE = 7;
export const OFFSET_POSITION = 10;
export const OFFSET_ROTATION = 13;
export const OFFSET_SCALE = 16;
export const FEEL_POSITION = 19;
export const FEEL_ROTATION = 22;
export const FEEL_SCALE = 25;
export const FEEL_PIVOT = 28;

/** Interpolates one snapshot value between the previous and the current Tick. */
export function mix(snapshot: Float64Array, offset: number, t: number): number {
  const previous = snapshot[PREVIOUS + offset];
  return previous + (snapshot[CURRENT + offset] - previous) * t;
}

/** Reads a quaternion stored at `offset`. */
export function readQuat(out: Quat, snapshot: Float64Array, offset: number): void {
  out.x = snapshot[offset];
  out.y = snapshot[offset + 1];
  out.z = snapshot[offset + 2];
  out.w = snapshot[offset + 3];
}

/** A visual offset (`mesh.offset` and `model.offset` share this shape). */
export interface VisualOffset {
  readonly position: Readonly<Vec3>;
  readonly rotationDeg: Readonly<Vec3>;
  readonly scale: Readonly<Vec3>;
}

/** An Entity with a transform (what the snapshot reads besides the offset). */
export type PosedEntity = EntityWith<"transform">;

/** Writes the live transform, mesh.offset and feelPose of `entity` at `base`. */
export function writeState(snapshot: Float64Array, base: number, entity: MeshEntity): void {
  writePoseState(snapshot, base, entity, entity.mesh.offset);
}

/** Writes the live transform, the given visual offset and feelPose of `entity` at `base`. */
export function writePoseState(
  snapshot: Float64Array,
  base: number,
  entity: PosedEntity,
  offset: VisualOffset,
): void {
  writeTransformState(snapshot, base, entity);
  writeOffsetAndFeel(snapshot, base, entity, offset);
}

/** Writes only the live transform of `entity` at `base` (10 values). */
export function writeTransformState(
  snapshot: Float64Array,
  base: number,
  entity: PosedEntity,
): void {
  const { position, rotation, scale } = entity.transform;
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
}

/** Writes the visual offset and feelPose of `entity` at `base` (19 values). */
export function writeOffsetAndFeel(
  snapshot: Float64Array,
  base: number,
  entity: Entity,
  offset: VisualOffset,
): void {
  snapshot[base + OFFSET_POSITION] = offset.position.x;
  snapshot[base + OFFSET_POSITION + 1] = offset.position.y;
  snapshot[base + OFFSET_POSITION + 2] = offset.position.z;
  snapshot[base + OFFSET_ROTATION] = offset.rotationDeg.x;
  snapshot[base + OFFSET_ROTATION + 1] = offset.rotationDeg.y;
  snapshot[base + OFFSET_ROTATION + 2] = offset.rotationDeg.z;
  snapshot[base + OFFSET_SCALE] = offset.scale.x;
  snapshot[base + OFFSET_SCALE + 1] = offset.scale.y;
  snapshot[base + OFFSET_SCALE + 2] = offset.scale.z;
  writeFeelPose(snapshot, base, entity);
}

/** Writes `feelPose` (read by Component name, U10), or the identity pose without one. */
function writeFeelPose(snapshot: Float64Array, base: number, entity: Entity): void {
  const pose = feelPoseOf(entity);
  if (pose === undefined) {
    for (let index = FEEL_POSITION; index < FEEL_SCALE; index++) snapshot[base + index] = 0;
    snapshot[base + FEEL_SCALE] = 1;
    snapshot[base + FEEL_SCALE + 1] = 1;
    snapshot[base + FEEL_SCALE + 2] = 1;
    snapshot[base + FEEL_PIVOT] = 0;
    return;
  }
  snapshot[base + FEEL_POSITION] = pose.position.x;
  snapshot[base + FEEL_POSITION + 1] = pose.position.y;
  snapshot[base + FEEL_POSITION + 2] = pose.position.z;
  snapshot[base + FEEL_ROTATION] = pose.rotationDeg.x;
  snapshot[base + FEEL_ROTATION + 1] = pose.rotationDeg.y;
  snapshot[base + FEEL_ROTATION + 2] = pose.rotationDeg.z;
  snapshot[base + FEEL_SCALE] = pose.scale.x;
  snapshot[base + FEEL_SCALE + 1] = pose.scale.y;
  snapshot[base + FEEL_SCALE + 2] = pose.scale.z;
  snapshot[base + FEEL_PIVOT] = pose.pivot === "center" ? 1 : 0;
}

/** True when the live Components equal the current snapshot. */
export function liveEqualsCurrent(snapshot: Float64Array, entity: MeshEntity): boolean {
  return livePoseEqualsCurrent(snapshot, entity, entity.mesh.offset);
}

/** True when the live transform, the given offset and feelPose equal the current snapshot. */
export function livePoseEqualsCurrent(
  snapshot: Float64Array,
  entity: PosedEntity,
  offset: VisualOffset,
): boolean {
  const { position, rotation, scale } = entity.transform;
  const c = CURRENT;
  return snapshot[c + POSITION] === position.x && snapshot[c + POSITION + 1] === position.y &&
    snapshot[c + POSITION + 2] === position.z && snapshot[c + ROTATION] === rotation.x &&
    snapshot[c + ROTATION + 1] === rotation.y && snapshot[c + ROTATION + 2] === rotation.z &&
    snapshot[c + ROTATION + 3] === rotation.w && snapshot[c + SCALE] === scale.x &&
    snapshot[c + SCALE + 1] === scale.y && snapshot[c + SCALE + 2] === scale.z &&
    snapshot[c + OFFSET_POSITION] === offset.position.x &&
    snapshot[c + OFFSET_POSITION + 1] === offset.position.y &&
    snapshot[c + OFFSET_POSITION + 2] === offset.position.z &&
    snapshot[c + OFFSET_ROTATION] === offset.rotationDeg.x &&
    snapshot[c + OFFSET_ROTATION + 1] === offset.rotationDeg.y &&
    snapshot[c + OFFSET_ROTATION + 2] === offset.rotationDeg.z &&
    snapshot[c + OFFSET_SCALE] === offset.scale.x &&
    snapshot[c + OFFSET_SCALE + 1] === offset.scale.y &&
    snapshot[c + OFFSET_SCALE + 2] === offset.scale.z &&
    feelEqualsCurrent(snapshot, entity);
}

function feelEqualsCurrent(snapshot: Float64Array, entity: Entity): boolean {
  const pose = feelPoseOf(entity);
  const c = CURRENT;
  if (pose === undefined) {
    return snapshot[c + FEEL_SCALE] === 1 && snapshot[c + FEEL_SCALE + 1] === 1 &&
      snapshot[c + FEEL_SCALE + 2] === 1 && snapshot[c + FEEL_POSITION] === 0 &&
      snapshot[c + FEEL_POSITION + 1] === 0 && snapshot[c + FEEL_POSITION + 2] === 0 &&
      snapshot[c + FEEL_ROTATION] === 0 && snapshot[c + FEEL_ROTATION + 1] === 0 &&
      snapshot[c + FEEL_ROTATION + 2] === 0;
  }
  return snapshot[c + FEEL_POSITION] === pose.position.x &&
    snapshot[c + FEEL_POSITION + 1] === pose.position.y &&
    snapshot[c + FEEL_POSITION + 2] === pose.position.z &&
    snapshot[c + FEEL_ROTATION] === pose.rotationDeg.x &&
    snapshot[c + FEEL_ROTATION + 1] === pose.rotationDeg.y &&
    snapshot[c + FEEL_ROTATION + 2] === pose.rotationDeg.z &&
    snapshot[c + FEEL_SCALE] === pose.scale.x && snapshot[c + FEEL_SCALE + 1] === pose.scale.y &&
    snapshot[c + FEEL_SCALE + 2] === pose.scale.z &&
    snapshot[c + FEEL_PIVOT] === (pose.pivot === "center" ? 1 : 0);
}
