/**
 * Axis Locks (PHY-08; M02 contract §4.3, §5.2): which translation and rotation axes of a body or
 * Character Controller are locked, from Component data and the current Perspective. Pure.
 *
 * @module
 */

import type { ComponentTypes, Perspective } from "@toyart/core";

/** Three per-axis flags (true = locked). */
export interface AxisFlags {
  x: boolean;
  y: boolean;
  z: boolean;
}

/** A fresh all-unlocked flag set (creation time only). */
export function noAxisFlags(): AxisFlags {
  return { x: false, y: false, z: false };
}

function set(out: AxisFlags, x: boolean, y: boolean, z: boolean): void {
  out.x = x;
  out.y = y;
  out.z = z;
}

/**
 * Effective locks of a `rigidBody` into `translation` and `rotation`: "perspective" locks Z
 * translation and X/Y rotation in sideScroller and X/Z rotation in topDown; "none" locks nothing;
 * "custom" copies lockTranslation / lockRotation.
 */
export function bodyAxisLocks(
  body: Readonly<ComponentTypes["rigidBody"]>,
  perspective: Perspective,
  translation: AxisFlags,
  rotation: AxisFlags,
): void {
  if (body.axisLocks === "custom") {
    set(translation, body.lockTranslation.x, body.lockTranslation.y, body.lockTranslation.z);
    set(rotation, body.lockRotation.x, body.lockRotation.y, body.lockRotation.z);
    return;
  }
  set(translation, false, false, false);
  set(rotation, false, false, false);
  if (body.axisLocks === "none") return;
  if (perspective === "sideScroller") {
    translation.z = true;
    set(rotation, true, true, false);
  } else if (perspective === "topDown") {
    set(rotation, true, false, true);
  }
}

/**
 * Is a Character Controller's Z translation locked (§5.2)? Platformer mode always uses the lane;
 * any mode does in the sideScroller Perspective.
 */
export function characterLocksZ(
  controller: Readonly<ComponentTypes["characterController"]>,
  perspective: Perspective,
): boolean {
  return controller.movement.mode === "platformer" || perspective === "sideScroller";
}

/** Zero the locked components of a velocity in place (Rapier locks clamp forces, not set velocity). */
export function zeroLocked(
  velocity: { x: number; y: number; z: number },
  locks: Readonly<AxisFlags>,
): void {
  if (locks.x) velocity.x = 0;
  if (locks.y) velocity.y = 0;
  if (locks.z) velocity.z = 0;
}
