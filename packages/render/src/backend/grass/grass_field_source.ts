/**
 * One Grass Field as the renderer sees it (REN-38; M21 contract §12.2): an authored `grassField`
 * Entity (`authored_grass_fields.ts`) or an Open World Chunk's implicit field
 * (`chunk_grass_fields.ts`), gathered by `grass_field_sources.ts`. Three-free.
 *
 * @module
 */

import type { GrassDensityGrid } from "@toyart/procgen";
import type { GrassBladeSegments } from "./grass_material.ts";
import type { GrassFieldTiles } from "./grass_tiles.ts";

/** The field values a draw reads. */
export interface GrassFieldParams {
  bladeHeight: number;
  wind: number;
  seed: number;
  colorSlot: string;
}

/** One field as the renderer sees it. */
export interface GrassFieldSource {
  /** `entity:<id>` or `chunk:<x>,<z>`. */
  readonly key: string;
  /** World position of the field's centre (y: the height the ground heights are relative to). */
  readonly centre: { readonly x: number; readonly y: number; readonly z: number };
  readonly size: { readonly x: number; readonly y: number };
  readonly grid: GrassDensityGrid;
  readonly tiles: GrassFieldTiles;
  /** `GRASS_HEIGHT_SAMPLES²` ground heights relative to `centre.y`. */
  readonly heights: Float32Array;
  /** Bumps whenever `heights` changes. */
  heightsVersion: number;
  readonly params: GrassFieldParams;
  /**
   * Segments of the field's blades (M23 §6.6): 2 for an Open World Chunk's implicit field, whose
   * short blades are seen over a wide view; absent: 3 (authored fields).
   */
  readonly bladeSegments?: GrassBladeSegments;
}
