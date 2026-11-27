/**
 * Light math (REN-10): key light direction and nearest-light selection. Pure, allocation-free.
 *
 * @module
 */

import { degToRad, type Vec3 } from "@toyart/core";
import type { StylePreset } from "@toyart/style";

/**
 * Unit vector from a lit point toward the key light (principles.md §4 convention): elevation above the
 * horizon, azimuth from the camera's backward direction toward the camera's left. With space
 * "camera" the azimuth is relative to `cameraYawDeg`; with "world" it ignores it.
 */
export function keyLightDirection(
  out: Vec3,
  key: Readonly<StylePreset["lighting"]["key"]>,
  cameraYawDeg: number,
): Vec3 {
  const yaw = key.space === "world" ? 0 : degToRad(cameraYawDeg);
  const elevation = degToRad(key.elevationDeg);
  const azimuth = degToRad(key.azimuthDeg);
  // A camera at yaw ψ looks toward (-sin ψ, 0, -cos ψ) (core yaw convention), so its backward
  // direction is (sin ψ, 0, cos ψ) and its left is (-cos ψ, 0, sin ψ).
  const backwardWeight = Math.cos(azimuth);
  const leftWeight = Math.sin(azimuth);
  const horizontalX = backwardWeight * Math.sin(yaw) - leftWeight * Math.cos(yaw);
  const horizontalZ = backwardWeight * Math.cos(yaw) + leftWeight * Math.sin(yaw);
  const horizontalLength = Math.cos(elevation);
  out.x = horizontalX * horizontalLength;
  out.y = Math.sin(elevation);
  out.z = horizontalZ * horizontalLength;
  return out;
}

function distanceSquared(a: Readonly<Vec3>, b: Readonly<Vec3>): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

/** Writes into `out` the indices of the `max` positions nearest to `target` (ties: lower index first); returns the count. No allocation. */
export function selectNearestLights(
  out: Int32Array,
  positions: readonly Readonly<Vec3>[],
  target: Readonly<Vec3>,
  max: number,
): number {
  const limit = Math.max(0, Math.min(Math.floor(max), out.length, positions.length));
  let count = 0;
  for (let index = 0; index < positions.length && limit > 0; index++) {
    const distance = distanceSquared(positions[index], target);
    // Insert into the sorted prefix out[0..count). The strict ">" keeps lower indices ahead of
    // higher ones at equal distance, because indices arrive in ascending order.
    let slot = count;
    while (slot > 0 && distanceSquared(positions[out[slot - 1]], target) > distance) slot--;
    if (slot >= limit) continue;
    const last = count < limit ? count : limit - 1;
    for (let move = last; move > slot; move--) out[move] = out[move - 1];
    out[slot] = index;
    if (count < limit) count++;
  }
  return count;
}
