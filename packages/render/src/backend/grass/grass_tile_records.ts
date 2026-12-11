/**
 * The tile records of one Grass Field draw (REN-38; M21 contract §12.2): the planned tiles of a
 * field, written into the rows of a small float texture the grass vertex stage reads. Pure,
 * three-free and allocation-free.
 *
 * Each draw (blades, cards) owns two rows of {@link GRASS_DRAW_TILES} RGBA texels:
 *
 * - row A: field-local x and z of the tile's −X −Z corner, its first instance, its tile key
 *   (`row × tilesX + column`, which seeds the blades so they stay put while the tile is drawn);
 * - row B: tile width and depth (m), card fade 0–1, instances of the tile.
 *
 * Instances run consecutively over the tiles, so the vertex stage finds an instance's tile by a
 * binary search over row A's first instances (unused slots start at {@link NO_TILE_START}).
 *
 * The planner's counts are the blades and cards a tile shows; the vertex stage draws each blade
 * where its own hash is below the density of its cell, so a tile gets `count / coverage`
 * instances (coverage at least {@link GRASS_MIN_COVERAGE}) and about `count` of them survive.
 *
 * @module
 */

import type { GrassFieldTiles, GrassTilePlan } from "./grass_tiles.ts";

/**
 * Tile slots per draw (the texture width, a power of two for the binary search): farther tiles
 * are not drawn. Sized for the worst Quality's card ring: at `ultra` (card range 137.5 m) a field
 * covering the whole ring has about π · 137.5² / 64 ≈ 928 card tiles, so the cards of any field
 * end in their fade, never in a hard edge (I1).
 */
export const GRASS_DRAW_TILES = 1024;

/** Texture rows: blades (A, B), then cards (A, B). */
export const GRASS_TILE_ROWS = 4;

/** First instance of an unused slot (beyond every real instance index). */
export const NO_TILE_START = 1e9;

/** The least coverage a tile's instance count is divided by (sparser tiles show fewer). */
export const GRASS_MIN_COVERAGE = 0.25;

/** Which of a field's two draws a record set describes. */
export type GrassDrawKind = "blades" | "cards";

/** Floats of one field's tile texture (`GRASS_DRAW_TILES × GRASS_TILE_ROWS` RGBA texels). */
export function grassTileTextureFloats(): number {
  return GRASS_DRAW_TILES * GRASS_TILE_ROWS * 4;
}

/**
 * Writes the records of field `fieldIndex`'s `kind` draw from `plan` into `data` (a field's tile
 * texture, {@link grassTileTextureFloats} floats) and returns the draw's instance count. Tiles
 * culled out of view (`plan.visible`, M23 §6.6) are left out. The planned blades or cards of the
 * tiles written are added to `plan.drawnBlades` / `plan.drawnCards`.
 */
export function writeGrassTileRecords(
  plan: GrassTilePlan,
  fieldIndex: number,
  field: GrassFieldTiles,
  kind: GrassDrawKind,
  data: Float32Array,
): number {
  const rowA = (kind === "blades" ? 0 : 2) * GRASS_DRAW_TILES * 4;
  const rowB = rowA + GRASS_DRAW_TILES * 4;
  let slot = 0;
  let instances = 0;
  for (let k = 0; k < plan.count && slot < GRASS_DRAW_TILES; k++) {
    const i = plan.order[k];
    if (plan.field[i] !== fieldIndex || plan.visible[i] === 0) continue;
    const count = kind === "blades" ? plan.bladeCount[i] : plan.cardCount[i];
    if (count === 0) continue;
    const key = plan.row[i] * field.tilesX + plan.column[i];
    const coverage = field.coverage[key];
    const drawn = Math.ceil(
      count / (coverage > GRASS_MIN_COVERAGE ? coverage : GRASS_MIN_COVERAGE),
    );
    const a = rowA + slot * 4;
    data[a] = plan.originX[i] - field.minX;
    data[a + 1] = plan.originZ[i] - field.minZ;
    data[a + 2] = instances;
    data[a + 3] = key;
    const b = rowB + slot * 4;
    data[b] = plan.width[i];
    data[b + 1] = plan.depth[i];
    data[b + 2] = kind === "blades" ? 0 : plan.fade[i];
    data[b + 3] = drawn;
    instances += drawn;
    if (kind === "blades") plan.drawnBlades += count;
    else plan.drawnCards += count;
    slot++;
  }
  for (; slot < GRASS_DRAW_TILES; slot++) {
    const a = rowA + slot * 4;
    if (data[a + 2] === NO_TILE_START) break; // the rest is still unused from an earlier Frame
    data[a + 2] = NO_TILE_START;
    data[rowB + slot * 4 + 3] = 0;
  }
  return instances;
}

/**
 * The slot whose instances hold `instance` (CPU reference of the vertex stage's binary search):
 * the last slot whose first instance is at most `instance`.
 */
export function grassTileSlotOf(data: Float32Array, kind: GrassDrawKind, instance: number): number {
  const rowA = (kind === "blades" ? 0 : 2) * GRASS_DRAW_TILES * 4;
  let slot = 0;
  for (let half = GRASS_DRAW_TILES / 2; half >= 1; half /= 2) {
    const candidate = slot + half;
    if (data[rowA + candidate * 4 + 2] <= instance) slot = candidate;
  }
  return slot;
}

/** A fresh tile texture's contents: every slot unused. */
export function emptyGrassTileTexture(): Float32Array {
  const data = new Float32Array(grassTileTextureFloats());
  for (let row = 0; row < GRASS_TILE_ROWS; row += 2) {
    for (let slot = 0; slot < GRASS_DRAW_TILES; slot++) {
      data[(row * GRASS_DRAW_TILES + slot) * 4 + 2] = NO_TILE_START;
    }
  }
  return data;
}
