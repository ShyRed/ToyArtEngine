/**
 * `renderer.pickRect` (M08 contract §6.1, box selection): the drawn Entities whose projected bounds
 * intersect a canvas rectangle, nearest first.
 *
 * Each candidate's bounds are the 8 corners of every pickable mesh's local geometry box (hulls and
 * the selection outline excluded, as in `pick.ts`) through its world matrix, projected through the
 * view of the last drawn Frame; corners behind the camera are left out, and a candidate with no
 * corner in front is never selected. "Nearest" is the smallest projected depth of any corner.
 *
 * @module
 */

import type { EntityId } from "@toyart/core";
import type { ProjectionSnapshot } from "../projection.ts";
import type { ProjectedPoint, ScreenRectLike } from "../renderer.ts";
import type { Box3, Object3D } from "../backend/three_types.ts";
import { collectPickableMeshes, type PickCandidate } from "./pick.ts";

/** The members of a mesh's geometry the bounds read. */
interface BoundedGeometry {
  boundingBox: Box3 | null;
  computeBoundingBox(): void;
}

/** Projected 2D bounds of one candidate, and its nearest depth. */
interface ProjectedBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  depth: number;
  /** Corners in front of the camera. */
  count: number;
}

const point: ProjectedPoint = { x: 0, y: 0, depth: 0 };
const meshes: Object3D[] = [];

/** Grows `bounds` by the projected corners of `mesh`'s geometry box. */
function addMeshBounds(
  mesh: Object3D,
  snapshot: ProjectionSnapshot,
  bounds: ProjectedBounds,
): void {
  const geometry = (mesh as { readonly geometry?: BoundedGeometry }).geometry;
  if (geometry === undefined) return;
  if (geometry.boundingBox === null) geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box === null) return;
  const m = mesh.matrixWorld.elements;
  for (let corner = 0; corner < 8; corner++) {
    const lx = corner & 1 ? box.max.x : box.min.x;
    const ly = corner & 2 ? box.max.y : box.min.y;
    const lz = corner & 4 ? box.max.z : box.min.z;
    const x = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
    const y = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
    const z = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
    if (!snapshot.projectRelative(x, y, z, point)) continue;
    bounds.minX = Math.min(bounds.minX, point.x);
    bounds.minY = Math.min(bounds.minY, point.y);
    bounds.maxX = Math.max(bounds.maxX, point.x);
    bounds.maxY = Math.max(bounds.maxY, point.y);
    bounds.depth = Math.min(bounds.depth, point.depth);
    bounds.count++;
  }
}

/** The rectangle with a positive width and height (a drag may run in any direction). */
function normalizedRect(rect: ScreenRectLike): ScreenRectLike {
  return {
    x: rect.width < 0 ? rect.x + rect.width : rect.x,
    y: rect.height < 0 ? rect.y + rect.height : rect.y,
    width: Math.abs(rect.width),
    height: Math.abs(rect.height),
  };
}

/**
 * The ids of the candidates `accept` lets through whose projected bounds intersect `rect` (CSS px
 * of the canvas), nearest first. Empty before the first Frame.
 */
export function pickRectCandidates(
  candidates: Iterable<PickCandidate>,
  snapshot: ProjectionSnapshot,
  rect: ScreenRectLike,
  accept: (candidate: PickCandidate) => boolean,
): EntityId[] {
  if (!snapshot.valid) return [];
  const area = normalizedRect(rect);
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  const found: { id: EntityId; depth: number }[] = [];
  for (const candidate of candidates) {
    if (!accept(candidate)) continue;
    const bounds: ProjectedBounds = {
      minX: Infinity,
      minY: Infinity,
      maxX: -Infinity,
      maxY: -Infinity,
      depth: Infinity,
      count: 0,
    };
    meshes.length = 0;
    collectPickableMeshes(candidate.object, meshes);
    for (let i = 0; i < meshes.length; i++) addMeshBounds(meshes[i], snapshot, bounds);
    if (bounds.count === 0) continue;
    const overlaps = bounds.maxX >= area.x && bounds.minX <= right && bounds.maxY >= area.y &&
      bounds.minY <= bottom;
    if (overlaps) found.push({ id: candidate.id, depth: bounds.depth });
  }
  meshes.length = 0;
  found.sort((a, b) => a.depth - b.depth || a.id - b.id);
  return found.map((entry) => entry.id);
}
