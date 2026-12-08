/**
 * Shaft Card placement (REN-34; M21 contract §6.3), pure and allocation-free.
 *
 * A card's transform is the lit spot where the shaft meets the ground; the card is a quad of
 * `size.x × size.y` metres that extends `size.y` along its axis (toward the key light when
 * `alignToLight`, else the transform's local +Y) and turns around that axis to face the camera.
 * The unit quad of the instanced mesh spans x ∈ [−0.5, 0.5], y ∈ [0, 1] (uv.y = 1 at the light end).
 *
 * @module
 */

import type { Quat, Vec3 } from "@toyart/core";

/** Floats per instance matrix. */
export const SHAFT_MATRIX_FLOATS = 16;

const right = { x: 0, y: 0, z: 0 };
const normal = { x: 0, y: 0, z: 0 };

/** The local +Y axis of `rotation`, into `out`. */
export function rotatedUp(rotation: Readonly<Quat>, out: Vec3): Vec3 {
  const { x, y, z, w } = rotation;
  out.x = 2 * (x * y - w * z);
  out.y = 1 - 2 * (x * x + z * z);
  out.z = 2 * (y * z + w * x);
  return out;
}

/**
 * Writes the column-major instance matrix of one card at `out[at..at + 16]`: columns right · sx,
 * axis · sy, the facing normal, and the render-space position. `axis` is a unit vector;
 * `toCamera` points from the card to the camera (any length).
 */
export function writeShaftCardMatrix(
  out: Float32Array,
  at: number,
  position: Readonly<Vec3>,
  axis: Readonly<Vec3>,
  toCamera: Readonly<Vec3>,
  sizeX: number,
  sizeY: number,
): void {
  // right = normalize(axis × toCamera), with a fallback when the camera looks along the axis.
  right.x = axis.y * toCamera.z - axis.z * toCamera.y;
  right.y = axis.z * toCamera.x - axis.x * toCamera.z;
  right.z = axis.x * toCamera.y - axis.y * toCamera.x;
  let length = Math.hypot(right.x, right.y, right.z);
  if (length < 1e-6) {
    // axis × (0, 0, 1), or axis × (1, 0, 0) for an axis along z.
    right.x = Math.abs(axis.z) > 0.9 ? 0 : axis.y;
    right.y = Math.abs(axis.z) > 0.9 ? axis.z : -axis.x;
    right.z = Math.abs(axis.z) > 0.9 ? -axis.y : 0;
    length = Math.hypot(right.x, right.y, right.z);
  }
  right.x /= length;
  right.y /= length;
  right.z /= length;
  normal.x = right.y * axis.z - right.z * axis.y;
  normal.y = right.z * axis.x - right.x * axis.z;
  normal.z = right.x * axis.y - right.y * axis.x;
  out[at] = right.x * sizeX;
  out[at + 1] = right.y * sizeX;
  out[at + 2] = right.z * sizeX;
  out[at + 3] = 0;
  out[at + 4] = axis.x * sizeY;
  out[at + 5] = axis.y * sizeY;
  out[at + 6] = axis.z * sizeY;
  out[at + 7] = 0;
  out[at + 8] = normal.x;
  out[at + 9] = normal.y;
  out[at + 10] = normal.z;
  out[at + 11] = 0;
  out[at + 12] = position.x;
  out[at + 13] = position.y;
  out[at + 14] = position.z;
  out[at + 15] = 1;
}
