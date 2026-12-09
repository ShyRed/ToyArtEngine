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
  // Locals, not scratch objects, and Math.sqrt, not Math.hypot (a builtin call that boxes its
  // arguments): the per-card Frame work allocates nothing (I7, m21_frame_alloc_test.ts).
  const ax = axis.x, ay = axis.y, az = axis.z;
  let rx = ay * toCamera.z - az * toCamera.y;
  let ry = az * toCamera.x - ax * toCamera.z;
  let rz = ax * toCamera.y - ay * toCamera.x;
  let length = Math.sqrt(rx * rx + ry * ry + rz * rz);
  if (length < 1e-6) {
    // axis × (0, 0, 1), or axis × (1, 0, 0) for an axis along z.
    const alongZ = Math.abs(az) > 0.9;
    rx = alongZ ? 0 : ay;
    ry = alongZ ? az : -ax;
    rz = alongZ ? -ay : 0;
    length = Math.sqrt(rx * rx + ry * ry + rz * rz);
  }
  rx /= length;
  ry /= length;
  rz /= length;
  out[at] = rx * sizeX;
  out[at + 1] = ry * sizeX;
  out[at + 2] = rz * sizeX;
  out[at + 3] = 0;
  out[at + 4] = ax * sizeY;
  out[at + 5] = ay * sizeY;
  out[at + 6] = az * sizeY;
  out[at + 7] = 0;
  out[at + 8] = ry * az - rz * ay; // normal = right × axis
  out[at + 9] = rz * ax - rx * az;
  out[at + 10] = rx * ay - ry * ax;
  out[at + 11] = 0;
  out[at + 12] = position.x;
  out[at + 13] = position.y;
  out[at + 14] = position.z;
  out[at + 15] = 1;
}
