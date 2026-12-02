/**
 * Avoid shapes (PROC-11; M11 contract §6.4, §8): circles, rects and segments in local XZ that
 * scatter keeps clear of. A shape's `Vec2` maps x → x and y → z.
 *
 * @module
 */

import type { AvoidShape } from "../recipes/recipe_document.ts";

/** True when (x, z) lies inside `shape` grown by `expand` meters. */
export function insideAvoidShape(x: number, z: number, shape: AvoidShape, expand = 0): boolean {
  switch (shape.kind) {
    case "circle":
      return Math.hypot(x - shape.center.x, z - shape.center.y) < shape.radius + expand;
    case "rect":
      return x > Math.min(shape.min.x, shape.max.x) - expand &&
        x < Math.max(shape.min.x, shape.max.x) + expand &&
        z > Math.min(shape.min.y, shape.max.y) - expand &&
        z < Math.max(shape.min.y, shape.max.y) + expand;
    case "segment":
      return segmentDistance(x, z, shape.a.x, shape.a.y, shape.b.x, shape.b.y) <
        shape.halfWidth + expand;
  }
}

/** True when (x, z) lies inside any of `shapes` grown by `expand`. */
export function insideAnyAvoidShape(
  x: number,
  z: number,
  shapes: readonly AvoidShape[],
  expand = 0,
): boolean {
  for (const shape of shapes) if (insideAvoidShape(x, z, shape, expand)) return true;
  return false;
}

/** Distance from (px, pz) to the segment a–b. */
function segmentDistance(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax, dz = bz - az;
  const lengthSquared = dx * dx + dz * dz;
  const t = lengthSquared === 0
    ? 0
    : Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lengthSquared));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}
