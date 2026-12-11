/**
 * Grass tile planning (REN-38; M21 contract §12.2, §12.3): which `GRASS_TILE_M` tiles of which
 * Grass Fields draw this Frame, nearest first, and how many blades or cards each gets. Pure,
 * three-free and allocation-free per Frame (a preallocated {@link GrassTilePlan}).
 *
 * - Tiles whose nearest point lies within `grassBladeRangeM × drawDistanceScale` get blades in
 *   proportion to their density coverage (`bladesPerM2` at `high`, scaled by the Quality's
 *   `grassBlades` budget against `high`'s), nearest first, until `grassBlades` is spent.
 * - Tiles beyond it up to twice the range (and blade tiles left without budget) get grass cards,
 *   one per {@link GRASS_CARD_M2} m² of covered area, fading out (dithered) over the last 20 %.
 * - Tiles without density draw nothing.
 *
 * @module
 */

import { densityCoverage, type GrassDensityGrid } from "@toyart/procgen";
import { GRASS_TILE_M } from "../../grass/grass_types.ts";
import { type QualitySettings, qualitySettings } from "../../quality.ts";

/** Covered ground per grass card beyond the blade range, m² (TUNED). */
export const GRASS_CARD_M2 = 0.5;

/** Share of the card range over which cards fade out (the last 20 %). */
export const GRASS_CARD_FADE_SHARE = 0.2;

/** The blade budget `bladesPerM2` is written for (`high`). */
const REFERENCE_BLADES = qualitySettings("high").grassBlades;

/** One Grass Field as the planner sees it (prepared when the field is built). */
export interface GrassFieldTiles {
  /** World x and z of the field's −X −Z corner. */
  readonly minX: number;
  readonly minZ: number;
  /** Field size, m (the last tile of a row or column may be partial). */
  readonly sizeX: number;
  readonly sizeZ: number;
  /** Tiles per axis: ceil(size / GRASS_TILE_M). */
  readonly tilesX: number;
  readonly tilesZ: number;
  /** Mean density 0–1 per tile, row-major (`tilesX × tilesZ`). */
  readonly coverage: Float32Array;
  /** Blades per m² at full density and `high`. */
  readonly bladesPerM2: number;
}

/** The Quality numbers the planner reads. */
export type GrassQuality = Pick<
  QualitySettings,
  "grassBlades" | "grassBladeRangeM" | "drawDistanceScale"
>;

/** A preallocated plan for at most `capacity` tiles; {@link planGrassTiles} fills it. */
export class GrassTilePlan {
  /** Most tiles one plan holds; farther tiles are dropped. */
  readonly capacity: number;
  /** Tiles planned this Frame. */
  count = 0;
  /** Blades over every tile (≤ the Quality's `grassBlades`). */
  blades = 0;
  /** Cards over every tile. */
  cards = 0;
  /** Planned blades of the tiles the draws hold (`writeGrassTileRecords`; `renderer.grass.stats`). */
  drawnBlades = 0;
  /** Planned cards of the tiles the draws hold (fewer than {@link cards} past the draw slots). */
  drawnCards = 0;
  /** Field index per tile. */
  readonly field: Int32Array;
  /** Tile column and row in its field. */
  readonly column: Int32Array;
  readonly row: Int32Array;
  /** World x, z of the tile's −X −Z corner, and its covered width and depth (m). */
  readonly originX: Float32Array;
  readonly originZ: Float32Array;
  readonly width: Float32Array;
  readonly depth: Float32Array;
  /** Distance from the view to the tile's nearest point, m. */
  readonly distance: Float32Array;
  /** Blades and cards of the tile. */
  readonly bladeCount: Uint32Array;
  readonly cardCount: Uint32Array;
  /** Card fade 0 (opaque) … 1 (gone). */
  readonly fade: Float32Array;
  /** Tile indices sorted nearest first (`order[0 .. count)`). */
  readonly order: Int32Array;
  /**
   * 1 while the tile is drawn, 0 when `cullGrassTiles` found it outside the view (M23 §6.6);
   * the planner sets every tile to 1.
   */
  readonly visible: Uint8Array;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.field = new Int32Array(capacity);
    this.column = new Int32Array(capacity);
    this.row = new Int32Array(capacity);
    this.originX = new Float32Array(capacity);
    this.originZ = new Float32Array(capacity);
    this.width = new Float32Array(capacity);
    this.depth = new Float32Array(capacity);
    this.distance = new Float32Array(capacity);
    this.bladeCount = new Uint32Array(capacity);
    this.cardCount = new Uint32Array(capacity);
    this.fade = new Float32Array(capacity);
    this.order = new Int32Array(capacity);
    this.visible = new Uint8Array(capacity);
  }
}

/**
 * The planner's view of a field whose centre is at world (`centreX`, `centreZ`): tile coverage
 * from the decoded density grid. Built once per field (and after each density edit).
 */
export function grassFieldTiles(
  grid: GrassDensityGrid,
  centreX: number,
  centreZ: number,
  size: { readonly x: number; readonly y: number },
  bladesPerM2: number,
): GrassFieldTiles {
  const tilesX = Math.max(1, Math.ceil(size.x / GRASS_TILE_M - 1e-9));
  const tilesZ = Math.max(1, Math.ceil(size.y / GRASS_TILE_M - 1e-9));
  const coverage = new Float32Array(tilesX * tilesZ);
  for (let row = 0; row < tilesZ; row++) {
    for (let column = 0; column < tilesX; column++) {
      const x0 = -size.x / 2 + column * GRASS_TILE_M;
      const z0 = -size.y / 2 + row * GRASS_TILE_M;
      coverage[row * tilesX + column] = densityCoverage(
        grid,
        x0,
        z0,
        Math.min(x0 + GRASS_TILE_M, size.x / 2),
        Math.min(z0 + GRASS_TILE_M, size.y / 2),
      );
    }
  }
  return {
    minX: centreX - size.x / 2,
    minZ: centreZ - size.y / 2,
    sizeX: size.x,
    sizeZ: size.y,
    tilesX,
    tilesZ,
    coverage,
    bladesPerM2,
  };
}

/** Blade range of a Quality, m. */
export function grassBladeRange(quality: GrassQuality): number {
  return quality.grassBladeRangeM * quality.drawDistanceScale;
}

/**
 * Plans the tiles of `fields` seen from `view` (world x, z) at `quality` into `out` and returns it.
 * Allocation-free.
 */
export function planGrassTiles(
  fields: readonly GrassFieldTiles[],
  view: { readonly x: number; readonly z: number },
  quality: GrassQuality,
  out: GrassTilePlan,
): GrassTilePlan {
  const range = grassBladeRange(quality);
  const cardRange = range * 2;
  out.count = 0;
  out.blades = 0;
  out.cards = 0;
  out.drawnBlades = 0;
  out.drawnCards = 0;
  for (let f = 0; f < fields.length; f++) collectTiles(fields[f], f, view, cardRange, out);
  sortNearestFirst(out);
  const scale = quality.grassBlades / REFERENCE_BLADES;
  let budget = quality.grassBlades;
  const fadeStart = cardRange * (1 - GRASS_CARD_FADE_SHARE);
  for (let k = 0; k < out.count; k++) {
    const i = out.order[k];
    const field = fields[out.field[i]];
    const covered = out.width[i] * out.depth[i] *
      field.coverage[out.row[i] * field.tilesX + out.column[i]];
    let blades = 0;
    if (out.distance[i] <= range && budget > 0) {
      blades = Math.min(budget, Math.round(covered * field.bladesPerM2 * scale));
      budget -= blades;
    }
    out.bladeCount[i] = blades;
    out.blades += blades;
    if (blades > 0) {
      out.cardCount[i] = 0;
      out.fade[i] = 0;
      continue;
    }
    // Beyond the blade range, or out of budget: cards keep the field from vanishing (I1).
    const cards = Math.ceil(covered / GRASS_CARD_M2);
    out.cardCount[i] = cards;
    out.cards += cards;
    const d = out.distance[i];
    out.fade[i] = d <= fadeStart ? 0 : Math.min(1, (d - fadeStart) / (cardRange - fadeStart));
  }
  return out;
}

/** Appends every covered tile of `field` within `maxDistance` of `view`. */
function collectTiles(
  field: GrassFieldTiles,
  fieldIndex: number,
  view: { readonly x: number; readonly z: number },
  maxDistance: number,
  out: GrassTilePlan,
): void {
  // Only the tile rows and columns that can be within reach.
  const c0 = Math.max(0, Math.floor((view.x - maxDistance - field.minX) / GRASS_TILE_M));
  const c1 = Math.min(
    field.tilesX - 1,
    Math.floor((view.x + maxDistance - field.minX) / GRASS_TILE_M),
  );
  const r0 = Math.max(0, Math.floor((view.z - maxDistance - field.minZ) / GRASS_TILE_M));
  const r1 = Math.min(
    field.tilesZ - 1,
    Math.floor((view.z + maxDistance - field.minZ) / GRASS_TILE_M),
  );
  for (let row = r0; row <= r1; row++) {
    for (let column = c0; column <= c1; column++) {
      if (field.coverage[row * field.tilesX + column] <= 0) continue;
      const x = field.minX + column * GRASS_TILE_M;
      const z = field.minZ + row * GRASS_TILE_M;
      const width = Math.min(GRASS_TILE_M, field.sizeX - column * GRASS_TILE_M);
      const depth = Math.min(GRASS_TILE_M, field.sizeZ - row * GRASS_TILE_M);
      const dx = view.x < x ? x - view.x : view.x > x + width ? view.x - x - width : 0;
      const dz = view.z < z ? z - view.z : view.z > z + depth ? view.z - z - depth : 0;
      const distance = Math.sqrt(dx * dx + dz * dz);
      if (distance > maxDistance || out.count >= out.capacity) continue;
      const i = out.count++;
      out.field[i] = fieldIndex;
      out.column[i] = column;
      out.row[i] = row;
      out.originX[i] = x;
      out.originZ[i] = z;
      out.width[i] = width;
      out.depth[i] = depth;
      out.distance[i] = distance;
      out.order[i] = i;
      out.visible[i] = 1;
    }
  }
}

/** Insertion sort of `order` by distance (stable; tiles are few, the order is nearly sorted). */
function sortNearestFirst(out: GrassTilePlan): void {
  const order = out.order;
  const distance = out.distance;
  for (let k = 1; k < out.count; k++) {
    const index = order[k];
    const d = distance[index];
    let j = k - 1;
    while (j >= 0 && distance[order[j]] > d) {
      order[j + 1] = order[j];
      j--;
    }
    order[j + 1] = index;
  }
}
