/**
 * Where a drop on the viewport lands (EDT-07, M08 §14.1): the picked point under the pointer, else
 * the editing plane (§7): the XY plane at the active layer depth in side-scroller Levels, the
 * ground plane (y = 0) otherwise.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { ContentRendererLike } from "../save/seams.ts";

/** The editing plane: a point on it and its unit normal. */
export interface EditingPlane {
  readonly point: Vec3;
  readonly normal: Vec3;
}

/** The editing plane of a Level: side-scroller XY at `layerDepth`, else the XZ ground plane. */
export function editingPlane(sideScroller: boolean, layerDepth: number): EditingPlane {
  return sideScroller
    ? { point: { x: 0, y: 0, z: layerDepth }, normal: { x: 0, y: 0, z: 1 } }
    : { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 } };
}

/** Where a ray meets a plane in front of its origin, or null. */
export function rayPlanePoint(
  ray: { readonly origin: Vec3; readonly direction: Vec3 },
  plane: EditingPlane,
): Vec3 | null {
  const n = plane.normal;
  const denominator = n.x * ray.direction.x + n.y * ray.direction.y + n.z * ray.direction.z;
  if (Math.abs(denominator) < 1e-9) return null;
  const t = (n.x * (plane.point.x - ray.origin.x) + n.y * (plane.point.y - ray.origin.y) +
    n.z * (plane.point.z - ray.origin.z)) / denominator;
  if (t < 0) return null;
  return {
    x: ray.origin.x + ray.direction.x * t,
    y: ray.origin.y + ray.direction.y * t,
    z: ray.origin.z + ray.direction.z * t,
  };
}

/** The drop point under canvas point (x, y): picked surface first, else the editing plane. */
export function dropPoint(
  renderer: ContentRendererLike,
  x: number,
  y: number,
  plane: EditingPlane,
): Vec3 | null {
  const hit = renderer.pick?.(x, y);
  if (hit !== null && hit !== undefined) return hit.point;
  const ray = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
  if (renderer.screenRay?.(x, y, ray) !== true) return null;
  return rayPlanePoint(ray, plane);
}
