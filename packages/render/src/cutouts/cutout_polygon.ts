/**
 * Paper Cutout polygon checks (REN-14, M03 contract §9.1, TAE2010). Pure.
 *
 * A `polygon` cutout needs 3..64 points forming a simple polygon with non-zero area. Either winding
 * is accepted; the geometry builder uses counter-clockwise order.
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";

/** Most points of a cutout polygon. */
export const CUTOUT_MAX_POINTS = 64;
/** Polygons with less area than this (m²) count as zero area. */
const MIN_AREA_M2 = 1e-8;

/** Why the polygon cannot be drawn (the TAE2010 reason), or null when it is valid. */
export function cutoutPolygonProblem(points: readonly Readonly<Vec2>[]): string | null {
  if (points.length < 3) return `the polygon has ${points.length} points (at least 3)`;
  if (points.length > CUTOUT_MAX_POINTS) {
    return `the polygon has ${points.length} points (at most ${CUTOUT_MAX_POINTS})`;
  }
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      return "the polygon has a non-finite point";
    }
  }
  if (selfIntersects(points)) return "the polygon is self-intersecting";
  if (Math.abs(signedArea(points)) < MIN_AREA_M2) return "the polygon has zero area";
  return null;
}

/** Signed area in m² (positive = counter-clockwise). */
export function signedArea(points: readonly Readonly<Vec2>[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index++) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** The points in counter-clockwise order (a reversed copy when they wind clockwise). */
export function counterClockwise(points: readonly Readonly<Vec2>[]): readonly Readonly<Vec2>[] {
  return signedArea(points) >= 0 ? points : [...points].reverse();
}

/** True when two non-adjacent edges touch or a vertex repeats. O(n²), n <= 64. */
function selfIntersects(points: readonly Readonly<Vec2>[]): boolean {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      if (adjacent) {
        if (samePoint(points[i], points[j])) return true;
        continue;
      }
      if (segmentsTouch(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) {
        return true;
      }
    }
  }
  return false;
}

function samePoint(a: Readonly<Vec2>, b: Readonly<Vec2>): boolean {
  return a.x === b.x && a.y === b.y;
}

function cross(o: Readonly<Vec2>, a: Readonly<Vec2>, b: Readonly<Vec2>): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function onSegment(p: Readonly<Vec2>, q: Readonly<Vec2>, r: Readonly<Vec2>): boolean {
  return Math.abs(cross(p, q, r)) < 1e-12 && Math.min(p.x, q.x) <= r.x &&
    r.x <= Math.max(p.x, q.x) && Math.min(p.y, q.y) <= r.y && r.y <= Math.max(p.y, q.y);
}

function segmentsTouch(
  a: Readonly<Vec2>,
  b: Readonly<Vec2>,
  c: Readonly<Vec2>,
  d: Readonly<Vec2>,
): boolean {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return onSegment(c, d, a) || onSegment(c, d, b) || onSegment(a, b, c) || onSegment(a, b, d);
}
