/**
 * Floating Origin conversions (CORE-09, ADR 0015). World Positions are float64 and absolute;
 * render and physics positions are relative to the Floating Origin and float32-safe.
 *
 * @module
 */

import type { Vec3 } from "../ecs/schema.ts";

/** float64 World Position -> float32-safe position relative to the Floating Origin. The only sanctioned conversion. */
export function toOriginRelative(
  out: Vec3,
  worldPosition: Readonly<Vec3>,
  origin: Readonly<Vec3>,
): Vec3 {
  out.x = worldPosition.x - origin.x;
  out.y = worldPosition.y - origin.y;
  out.z = worldPosition.z - origin.z;
  return out;
}

/** Position relative to the Floating Origin -> absolute float64 World Position. */
export function fromOriginRelative(
  out: Vec3,
  relative: Readonly<Vec3>,
  origin: Readonly<Vec3>,
): Vec3 {
  out.x = relative.x + origin.x;
  out.y = relative.y + origin.y;
  out.z = relative.z + origin.z;
  return out;
}
