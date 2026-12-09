/**
 * Grass Field rendering types and constants (REN-38; M21 contract §12, ADR 0127). Three-free.
 *
 * @module
 */

/** Edge of one grass planning tile, m (§12.2). */
export const GRASS_TILE_M = 8;

/** Grass Benders uploaded per Frame (the nearest ones, §12.2). */
export const GRASS_MAX_BENDERS = 16;

/** What `renderer.grass.stats` reports for the last Frame. */
export interface GrassStats {
  /** Blades drawn. */
  readonly blades: number;
  /** Grass cards drawn beyond the blade range. */
  readonly cards: number;
  /** Tiles planned. */
  readonly tiles: number;
  /** Grass Benders uploaded. */
  readonly benders: number;
}

/** `renderer.grass`: the Grass Fields of the current Level. */
export interface RenderGrass {
  readonly stats: GrassStats;
}
