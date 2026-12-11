/**
 * `renderer.pickRect` (M08 contract §6.1, box selection): the drawn Entities whose projected bounds
 * intersect a canvas rectangle, nearest first.
 *
 * Each candidate's bounds are the 8 corners of every pickable mesh's local geometry box (hulls and
 * the selection outline excluded, as in `pick.ts`) through its world matrix, projected through the
 * view of the last drawn Frame; corners behind the camera are left out, and a candidate with no
 * corner in front is never selected. "Nearest" is the smallest projected depth of any corner.
 * A batch of several Entities (an Owner Batch with `ownerAt`, M23 §4.1) counts each instance's
 * box for the Entity that instance draws.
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

/** A new empty {@link ProjectedBounds}. */
function emptyBounds(): ProjectedBounds {
  return {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    depth: Infinity,
    count: 0,
  };
}

/** The members of an instanced mesh the per-instance bounds read. */
interface InstancedLike {
  readonly isInstancedMesh?: boolean;
  readonly count: number;
  readonly instanceMatrix: { readonly array: ArrayLike<number> };
}

/** `a · b` of two column-major 4 × 4 matrices (b at `offset`). */
function multiply(a: ArrayLike<number>, b: ArrayLike<number>, offset: number): number[] {
  const out = new Array<number>(16);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[offset + column * 4 + k];
      out[column * 4 + row] = sum;
    }
  }
  return out;
}

/**
 * Grows the bounds of each instance's owner (`ownerAt`, accepted ones only) by that instance's
 * projected geometry box.
 */
function addInstanceBounds(
  candidate: PickCandidate,
  mesh: Object3D,
  snapshot: ProjectionSnapshot,
  accept: (candidate: PickCandidate) => boolean,
  byOwner: Map<EntityId, ProjectedBounds>,
): void {
  const instanced = mesh as unknown as InstancedLike;
  const ownerAt = candidate.ownerAt!;
  if (instanced.isInstancedMesh !== true) return;
  for (let instance = 0; instance < instanced.count; instance++) {
    const owner = ownerAt(mesh, instance);
    if (owner === null || !accept({ ...candidate, id: owner })) continue;
    let bounds = byOwner.get(owner);
    if (bounds === undefined) byOwner.set(owner, bounds = emptyBounds());
    const matrix = multiply(
      mesh.matrixWorld.elements,
      instanced.instanceMatrix.array,
      instance * 16,
    );
    addMeshBounds(mesh, snapshot, bounds, matrix);
  }
}

/** Grows `bounds` by the projected corners of `mesh`'s geometry box (under `matrix`, default its world matrix). */
function addMeshBounds(
  mesh: Object3D,
  snapshot: ProjectionSnapshot,
  bounds: ProjectedBounds,
  matrix: ArrayLike<number> = mesh.matrixWorld.elements,
): void {
  const geometry = (mesh as { readonly geometry?: BoundedGeometry }).geometry;
  if (geometry === undefined) return;
  if (geometry.boundingBox === null) geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box === null) return;
  const m = matrix;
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
  const consider = (id: EntityId, bounds: ProjectedBounds) => {
    if (bounds.count === 0) return;
    const overlaps = bounds.maxX >= area.x && bounds.minX <= right && bounds.maxY >= area.y &&
      bounds.minY <= bottom;
    if (overlaps) found.push({ id, depth: bounds.depth });
  };
  const batched = new Map<EntityId, ProjectedBounds>();
  for (const candidate of candidates) {
    const ownerAt = candidate.ownerAt;
    if (ownerAt === undefined && !accept(candidate)) continue;
    const bounds = emptyBounds();
    meshes.length = 0;
    collectPickableMeshes(candidate.object, meshes);
    for (let i = 0; i < meshes.length; i++) {
      if (ownerAt === undefined) addMeshBounds(meshes[i], snapshot, bounds);
      else addInstanceBounds(candidate, meshes[i], snapshot, accept, batched);
    }
    if (ownerAt === undefined) consider(candidate.id, bounds);
  }
  for (const [id, bounds] of batched) consider(id, bounds);
  meshes.length = 0;
  found.sort((a, b) => a.depth - b.depth || a.id - b.id);
  return found.map((entry) => entry.id);
}
