/**
 * Where the Kit brush paints (EDT-09, M11 contract §13.1): the paint plane of the Level's
 * Perspective, the Kit Grid Entity a stroke paints into, and the cell under the pointer from the
 * screen ray (`renderer.screenRay`) intersected with that plane, never from picking scene geometry.
 *
 * - `topDown` and `full3d`: plane `xz` at `y = layer × layerHeight` above the grid Entity.
 * - `sideScroller`: plane `xy` at the active depth layer (`ui.layerDepth`, EDT-25); one grid per
 *   depth layer.
 *
 * A grid Entity's own translation is honoured; its rotation and scale are not (the brush creates
 * grids unrotated at scale 1).
 *
 * @module
 */

import type { Perspective, Vec3, World } from "@toyart/core";
import type { KitCellKey } from "@toyart/procgen";
import type { Ray } from "../gizmos/gizmo_math.ts";
import { rayPlanePoint } from "../assets_panel/viewport_drop.ts";
import { cellAtPoint, cellCenter, type KitPlane } from "./kit_cells.ts";

/** Default height step between layers of a new `xz` grid (the `kitGrid` default, §9.5). */
export const DEFAULT_LAYER_HEIGHT_M = 0.5;

/** The plane a Perspective paints on. */
export function planeOfPerspective(perspective: Perspective): KitPlane {
  return perspective === "sideScroller" ? "xy" : "xz";
}

/** Depths of two `xy` grids closer than this (m) are on the same depth layer. */
const DEPTH_EPSILON_M = 1e-3;

/** A Kit Grid Entity as the brush sees it. */
export interface KitGridTarget {
  readonly uid: string;
  /** The grid Entity's position (its local origin in World space). */
  readonly origin: Vec3;
  readonly plane: KitPlane;
  readonly cellSize: number;
  readonly layerHeight: number;
}

/**
 * The Kit Grid Entity the brush paints into: the first (by Stable ID) with the same `kit` and
 * `plane` and, for `xy`, its Entity at `depth`; null when the Level has none yet.
 */
export function findKitGrid(
  world: World,
  kit: string,
  plane: KitPlane,
  depth: number,
): KitGridTarget | null {
  let found: KitGridTarget | null = null;
  for (const entity of world.entities) {
    const grid = entity.kitGrid;
    const uid = entity.uid?.value;
    if (grid === undefined || uid === undefined) continue;
    if (grid.kit !== kit || grid.plane !== plane) continue;
    const origin = entity.transform?.position ?? { x: 0, y: 0, z: 0 };
    if (plane === "xy" && Math.abs(origin.z - depth) > DEPTH_EPSILON_M) continue;
    if (found !== null && found.uid < uid) continue;
    found = {
      uid,
      origin: { x: origin.x, y: origin.y, z: origin.z },
      plane,
      cellSize: grid.cellSize,
      layerHeight: grid.layerHeight,
    };
  }
  return found;
}

/**
 * The cell of `target` under `ray`, or null when the ray misses the paint plane (parallel or
 * behind the camera). `layer` is the height layer of an `xz` grid.
 */
export function cellUnderRay(ray: Ray, target: KitGridTarget, layer: number): KitCellKey | null {
  const { origin } = target;
  const plane = target.plane === "xz"
    ? {
      point: { x: origin.x, y: origin.y + layer * target.layerHeight, z: origin.z },
      normal: { x: 0, y: 1, z: 0 },
    }
    : { point: origin, normal: { x: 0, y: 0, z: 1 } };
  const hit = rayPlanePoint(ray, plane);
  if (hit === null) return null;
  const local = { x: hit.x - origin.x, y: hit.y - origin.y, z: hit.z - origin.z };
  return cellAtPoint(local, target.plane, target.cellSize, layer);
}

/**
 * The four World-space corners of `cell`'s square on the paint plane (the hover outline), in
 * order around the square.
 */
export function cellCorners(cell: KitCellKey, target: KitGridTarget): Vec3[] {
  const center = cellCenter(cell, target.plane, target.cellSize, target.layerHeight);
  const half = target.cellSize / 2;
  const { origin } = target;
  const at = (du: number, dv: number): Vec3 =>
    target.plane === "xz"
      ? { x: origin.x + center.x + du, y: origin.y + center.y, z: origin.z + center.z + dv }
      : { x: origin.x + center.x + du, y: origin.y + center.y + dv, z: origin.z };
  return [at(-half, -half), at(half, -half), at(half, half), at(-half, half)];
}
