/**
 * Decor Cells (PERF-01, PERF-06; M23 contract §6.1), three-free:
 *
 * - **Split.** A decor placement (one that fades with distance) with more than
 *   {@link DECOR_CELL_INSTANCES} instances becomes one placement per {@link DECOR_CELL_M} Decor Cell
 *   of the owner's XZ plane when its draws are built, binned by instance origin. Each cell keeps
 *   the instances in their order, so its ranks stay ascending and the decor density still sets
 *   `mesh.count`; the cells share the placement's mesh key (one geometry).
 * - **Cull.** Per Frame a decor draw is hidden on the CPU when the nearest point of its bounding
 *   sphere is farther than the decor cull distance (`LAYER_CULL_DISTANCE.decor ×
 *   drawDistanceScale`) from the camera. Every instance in it is then beyond the distance where
 *   the vertex stage has already shrunk it onto its origin, so the picture is unchanged (I3); the
 *   vertex shrink stays for the fade band.
 *
 * The cull reads a precomputed sphere ({@link DecorSphere}, in the owner's space) and the owner's
 * transform; it allocates nothing (I4).
 *
 * @module
 */

import type { Quat, Vec3 } from "@toyart/core";
import type { GeneratedPlacement } from "./generated_types.ts";
import { TINT_FLOATS, TRANSFORM_FLOATS } from "./instance_data.ts";

/** Decor placements with more instances than this are split into Decor Cells (TUNED). */
export const DECOR_CELL_INSTANCES = 16;
/** The edge of a Decor Cell, metres (TUNED). */
export const DECOR_CELL_M = 32;

/** A decor draw's bounding sphere in its owner's space (from the instanced mesh's sphere). */
export interface DecorSphere {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
}

/** The owner transform the cull places a sphere with (a `transform` Component, structurally). */
export interface DecorOwnerTransform {
  readonly position: Readonly<Vec3>;
  readonly rotation: Readonly<Quat>;
  readonly scale: Readonly<Vec3>;
}

/**
 * The placements a placement is drawn as: itself when it is not decor (`fades` false) or holds at
 * most {@link DECOR_CELL_INSTANCES} instances, else one per Decor Cell in the order the cells are
 * first met, each keeping its instances' order.
 */
export function splitDecorCells(placement: GeneratedPlacement): readonly GeneratedPlacement[] {
  const count = placement.ranks.length;
  if (!placement.fades || count <= DECOR_CELL_INSTANCES) return [placement];
  const bins = new Map<string, number[]>();
  const transforms = placement.transforms;
  for (let index = 0; index < count; index++) {
    const t = index * TRANSFORM_FLOATS;
    const key = `${Math.floor(transforms[t] / DECOR_CELL_M)},${
      Math.floor(transforms[t + 2] / DECOR_CELL_M)
    }`;
    let bin = bins.get(key);
    if (bin === undefined) {
      bin = [];
      bins.set(key, bin);
    }
    bin.push(index);
  }
  if (bins.size === 1) return [placement];
  const cells: GeneratedPlacement[] = [];
  for (const indices of bins.values()) cells.push(cellPlacement(placement, indices));
  return cells;
}

/** The placement of the instances at `indices` (ascending) of `placement`. */
function cellPlacement(placement: GeneratedPlacement, indices: readonly number[]) {
  const transforms = new Float32Array(indices.length * TRANSFORM_FLOATS);
  const tints = placement.tints === null ? null : new Float32Array(indices.length * TINT_FLOATS);
  const ranks = new Float32Array(indices.length);
  for (let at = 0; at < indices.length; at++) {
    const index = indices[at];
    transforms.set(
      placement.transforms.subarray(index * TRANSFORM_FLOATS, (index + 1) * TRANSFORM_FLOATS),
      at * TRANSFORM_FLOATS,
    );
    if (tints !== null && placement.tints !== null) {
      tints.set(
        placement.tints.subarray(index * TINT_FLOATS, (index + 1) * TINT_FLOATS),
        at * TINT_FLOATS,
      );
    }
    ranks[at] = placement.ranks[index];
  }
  return { ...placement, transforms, tints, ranks };
}

/**
 * True when the nearest point of `sphere`, placed by `owner`, is farther than `cullDistance` from
 * `camera` (see the module doc). Allocation-free: one function, compared squared, no number
 * returned across a call (a returned fraction would be boxed outside optimized code).
 */
export function decorCellCulled(
  sphere: DecorSphere,
  owner: DecorOwnerTransform,
  camera: Readonly<Vec3>,
  cullDistance: number,
): boolean {
  const position = owner.position;
  const q = owner.rotation;
  const scale = owner.scale;
  const vx = sphere.x * scale.x;
  const vy = sphere.y * scale.y;
  const vz = sphere.z * scale.z;
  // v + 2w(q × v) + 2 q × (q × v), q = (x, y, z) the vector part
  const tx = 2 * (q.y * vz - q.z * vy);
  const ty = 2 * (q.z * vx - q.x * vz);
  const tz = 2 * (q.x * vy - q.y * vx);
  const dx = position.x + vx + q.w * tx + (q.y * tz - q.z * ty) - camera.x;
  const dy = position.y + vy + q.w * ty + (q.z * tx - q.x * tz) - camera.y;
  const dz = position.z + vz + q.w * tz + (q.x * ty - q.y * tx) - camera.z;
  let scaleMax = scale.x < 0 ? -scale.x : scale.x;
  const sy = scale.y < 0 ? -scale.y : scale.y;
  const sz = scale.z < 0 ? -scale.z : scale.z;
  if (sy > scaleMax) scaleMax = sy;
  if (sz > scaleMax) scaleMax = sz;
  const reach = cullDistance + sphere.radius * scaleMax;
  return dx * dx + dy * dy + dz * dz > reach * reach;
}
