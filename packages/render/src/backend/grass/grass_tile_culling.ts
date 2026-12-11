/**
 * Grass tile culling (REN-38; M23 contract §6.6): after the planner spent the blade budget over
 * every tile around the camera (`planGrassTiles`, nearest first, behind the camera too), the tiles
 * whose bounds lie outside the camera's view frustum are left out of the draws. The plan itself is
 * unchanged, so every tile in view keeps its blades or cards, its counts and its seeds, and the
 * drawn grass is the same picture with fewer triangles. Pure, three-free and allocation-free per
 * Frame.
 *
 * A tile's bounds are its ground rectangle widened by {@link GRASS_CULL_MARGIN_M} (blade and card
 * width, lean and sway), from the lowest ground height under it to the highest plus
 * {@link GRASS_CULL_HEIGHT_SHARE} blade heights. Ground heights come from the field's height grid
 * ({@link GrassTileHeights}, recomputed when the field's `heightsVersion` moves).
 *
 * @module
 */

import { GRASS_TILE_M } from "../../grass/grass_types.ts";
import { GRASS_HEIGHT_SAMPLES } from "./grass_heights.ts";
import type { GrassFieldTiles, GrassTilePlan } from "./grass_tiles.ts";

/** Horizontal margin around a tile's ground rectangle, m (blade and card width, lean, sway). */
export const GRASS_CULL_MARGIN_M = 1;

/** Tallest drawn blade or card in blade heights, plus room for the lean (conservative). */
export const GRASS_CULL_HEIGHT_SHARE = 1.5;

/** The lowest and highest ground height under each tile of one field, relative to its centre. */
export class GrassTileHeights {
  /** The field's `heightsVersion` the ranges were computed from (−1: never). */
  version = -1;
  readonly minY: Float32Array;
  readonly maxY: Float32Array;

  constructor(tiles: number) {
    this.minY = new Float32Array(tiles);
    this.maxY = new Float32Array(tiles);
  }
}

/** The field values the tile bounds read. */
export interface GrassCullField {
  readonly centre: { readonly x: number; readonly y: number; readonly z: number };
  readonly size: { readonly x: number; readonly y: number };
  /** `GRASS_HEIGHT_SAMPLES²` ground heights relative to `centre.y`. */
  readonly heights: Float32Array;
  readonly heightsVersion: number;
  readonly params: { readonly bladeHeight: number };
}

/**
 * Recomputes `out`'s per-tile height ranges from `field`'s height grid when its `heightsVersion`
 * moved: each tile takes the samples of every grid cell it touches (the blades interpolate
 * bilinearly between them, so they stay within that range).
 */
export function updateGrassTileHeights(
  out: GrassTileHeights,
  tiles: GrassFieldTiles,
  field: GrassCullField,
): GrassTileHeights {
  if (out.version === field.heightsVersion) return out;
  out.version = field.heightsVersion;
  const last = GRASS_HEIGHT_SAMPLES - 1;
  const heights = field.heights;
  for (let row = 0; row < tiles.tilesZ; row++) {
    const z0 = row * GRASS_TILE_M;
    const z1 = Math.min(z0 + GRASS_TILE_M, field.size.y);
    const r0 = Math.max(0, Math.floor((z0 / field.size.y) * last));
    const r1 = Math.min(last, Math.ceil((z1 / field.size.y) * last));
    for (let column = 0; column < tiles.tilesX; column++) {
      const x0 = column * GRASS_TILE_M;
      const x1 = Math.min(x0 + GRASS_TILE_M, field.size.x);
      const c0 = Math.max(0, Math.floor((x0 / field.size.x) * last));
      const c1 = Math.min(last, Math.ceil((x1 / field.size.x) * last));
      let low = Infinity;
      let high = -Infinity;
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const h = heights[r * GRASS_HEIGHT_SAMPLES + c];
          if (h < low) low = h;
          if (h > high) high = h;
        }
      }
      const tile = row * tiles.tilesX + column;
      out.minY[tile] = low;
      out.maxY[tile] = high;
    }
  }
  return out;
}

/**
 * Marks the planned tiles of field `fieldIndex` whose bounds lie outside `planes` as not visible
 * (`plan.visible`), so `writeGrassTileRecords` leaves them out. `planes` are five `(a, b, c, d)`
 * planes in render space (`writeFrustumPlanes`: inside where `a·x + b·y + c·z + d ≥ 0`); `origin`
 * is the Floating Origin (render space = world − origin). Allocation-free.
 */
export function cullGrassTiles(
  plan: GrassTilePlan,
  fieldIndex: number,
  tiles: GrassFieldTiles,
  heights: GrassTileHeights,
  field: GrassCullField,
  planes: Float64Array,
  origin: { readonly x: number; readonly y: number; readonly z: number },
): void {
  const top = field.params.bladeHeight * GRASS_CULL_HEIGHT_SHARE;
  for (let k = 0; k < plan.count; k++) {
    const i = plan.order[k];
    if (plan.field[i] !== fieldIndex) continue;
    const tile = plan.row[i] * tiles.tilesX + plan.column[i];
    // Through a preallocated box: fractional locals across calls box in V8's mid tier.
    BOX[0] = plan.originX[i] - GRASS_CULL_MARGIN_M - origin.x;
    BOX[1] = field.centre.y + heights.minY[tile] - GRASS_CULL_MARGIN_M - origin.y;
    BOX[2] = plan.originZ[i] - GRASS_CULL_MARGIN_M - origin.z;
    BOX[3] = plan.originX[i] + plan.width[i] + GRASS_CULL_MARGIN_M - origin.x;
    BOX[4] = field.centre.y + heights.maxY[tile] + top + GRASS_CULL_MARGIN_M - origin.y;
    BOX[5] = plan.originZ[i] + plan.depth[i] + GRASS_CULL_MARGIN_M - origin.z;
    plan.visible[i] = boxInFrustum(planes, BOX) ? 1 : 0;
  }
}

/** Min x, y, z then max x, y, z of the tile being tested. */
const BOX = new Float64Array(6);

/**
 * True unless the box (min x, y, z, max x, y, z) lies wholly outside one of the planes: the
 * corner farthest along a plane's normal is outside it.
 */
export function boxInFrustum(planes: Float64Array, box: Float64Array): boolean {
  for (let p = 0; p + 3 < planes.length; p += 4) {
    const distance = planes[p] * box[planes[p] >= 0 ? 3 : 0] +
      planes[p + 1] * box[planes[p + 1] >= 0 ? 4 : 1] +
      planes[p + 2] * box[planes[p + 2] >= 0 ? 5 : 2] + planes[p + 3];
    if (distance < 0) return false;
  }
  return true;
}
