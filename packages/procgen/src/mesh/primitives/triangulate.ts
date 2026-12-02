/**
 * Ear-clipping triangulation of a simple polygon (internal; extrusion caps).
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";

/** Signed area (positive when counter-clockwise in the x/y plane of the points). */
export function signedArea(points: readonly Vec2[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

/**
 * Triangles (index triples into `points`) covering a simple polygon, each counter-clockwise in
 * the points' own x/y plane. O(n²); fine for outlines of a few dozen points.
 */
export function triangulatePolygon(points: readonly Vec2[]): number[] {
  const ccw = signedArea(points) >= 0;
  const remaining = points.map((_, i) => i);
  if (!ccw) remaining.reverse();
  const triangles: number[] = [];
  let guard = remaining.length * remaining.length + 8;
  while (remaining.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < remaining.length; i++) {
      const prev = remaining[(i - 1 + remaining.length) % remaining.length];
      const current = remaining[i];
      const next = remaining[(i + 1) % remaining.length];
      if (!isEar(points, remaining, prev, current, next)) continue;
      triangles.push(prev, current, next);
      remaining.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break; // degenerate input: fan the rest
  }
  for (let i = 1; i + 1 < remaining.length; i++) {
    triangles.push(remaining[0], remaining[i], remaining[i + 1]);
  }
  return triangles;
}

function cross(o: Vec2, a: Vec2, b: Vec2): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function isEar(
  points: readonly Vec2[],
  remaining: readonly number[],
  prev: number,
  current: number,
  next: number,
): boolean {
  const a = points[prev], b = points[current], c = points[next];
  if (cross(a, b, c) <= 1e-12) return false;
  for (const index of remaining) {
    if (index === prev || index === current || index === next) continue;
    const p = points[index];
    if (cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0) return false;
  }
  return true;
}
