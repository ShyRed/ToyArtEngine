/**
 * The only conversion between World Positions (float64, Component data) and the origin-relative
 * translations Rapier stores (M02 contract §7.2, invariant P2). Every physics file that converts
 * goes through these two functions; `origin_convert_test.ts` greps the package for other users of
 * core's `toOriginRelative` / `fromOriginRelative`.
 *
 * @module
 */

import { fromOriginRelative, toOriginRelative, type Vec3 } from "@toyart/core";

/** World Position -> origin-relative translation (what Rapier stores), into `out`. */
export function toPhysicsPosition(
  out: Vec3,
  position: Readonly<Vec3>,
  origin: Readonly<Vec3>,
): Vec3 {
  return toOriginRelative(out, position, origin);
}

/** Origin-relative translation (what Rapier reports) -> World Position, into `out`. */
export function toWorldPosition(
  out: Vec3,
  relative: Readonly<Vec3>,
  origin: Readonly<Vec3>,
): Vec3 {
  return fromOriginRelative(out, relative, origin);
}
