/**
 * The per-field values of the shared grass materials (REN-38; M21 contract §12.2): one field's
 * tile, density and height textures and its uniform values, kept on each of its draws as
 * `userData[GRASS_FIELD_USER_DATA]`. The backend's one blade and one card material read them per
 * drawn object (`grass_material.ts`), so a new field (an Open World Chunk streaming in) builds no
 * node material and no pipeline (I2).
 *
 * @module
 */

import type { GrassDensityGrid } from "@toyart/procgen";
import { GRASS_HEIGHT_SAMPLES } from "./grass_heights.ts";
import type { Any } from "./grass_material.ts";
import { emptyGrassTileTexture, GRASS_DRAW_TILES, GRASS_TILE_ROWS } from "./grass_tile_records.ts";

/** The `userData` key of a grass draw's {@link GrassFieldValues}. */
export const GRASS_FIELD_USER_DATA = "toyartGrassField";

/** One field's textures and uniform values (three objects are written in place). */
export interface GrassFieldValues {
  /** Tile records (`GRASS_DRAW_TILES × GRASS_TILE_ROWS` RGBA float texels). */
  readonly tiles: Any;
  /** Density bytes (`columns × rows`, red). */
  readonly density: Any;
  /** Ground heights (`GRASS_HEIGHT_SAMPLES²` floats, red). */
  readonly heights: Any;
  /** Render-space position of the field's −X −Z corner at its own height (`Vector3`). */
  readonly offset: Any;
  /** Field size (x, z), m (`Vector2`). */
  readonly size: Any;
  /** Density grid (columns, rows) (`Vector2`). */
  readonly grid: Any;
  cellM: number;
  bladeHeight: number;
  wind: number;
  /** The field's seed as an unsigned 32-bit integer. */
  seed: number;
  /** Linear colour of the field's Palette Slot (`Color`). */
  readonly color: Any;
}

/** The values of a field with `grid` and `size` (tiles empty, heights 0, colour a felt green). */
export function createGrassFieldValues(
  three: Any,
  grid: GrassDensityGrid,
  size: { readonly x: number; readonly y: number },
): GrassFieldValues {
  return {
    tiles: dataTexture(
      three,
      emptyGrassTileTexture(),
      GRASS_DRAW_TILES,
      GRASS_TILE_ROWS,
      "rgba",
    ),
    density: densityTexture(three, grid),
    heights: dataTexture(
      three,
      new Float32Array(GRASS_HEIGHT_SAMPLES * GRASS_HEIGHT_SAMPLES),
      GRASS_HEIGHT_SAMPLES,
      GRASS_HEIGHT_SAMPLES,
      "red",
    ),
    offset: new three.Vector3(),
    size: new three.Vector2(size.x, size.y),
    grid: new three.Vector2(grid.columns, grid.rows),
    cellM: grid.cellM,
    bladeHeight: 0,
    wind: 0,
    seed: 0,
    color: new three.Color(0.3, 0.6, 0.25),
  };
}

/** Frees the field's textures. */
export function disposeGrassFieldValues(values: GrassFieldValues): void {
  values.tiles.dispose();
  values.density.dispose();
  values.heights.dispose();
}

/** A float texture read with texel loads (nearest, no mipmaps). */
function dataTexture(
  three: Any,
  data: Float32Array,
  width: number,
  height: number,
  format: "rgba" | "red",
): Any {
  const texture = new three.DataTexture(
    data,
    width,
    height,
    format === "rgba" ? three.RGBAFormat : three.RedFormat,
    three.FloatType,
  );
  texture.minFilter = three.NearestFilter;
  texture.magFilter = three.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** The density grid as a one-byte red texture. */
function densityTexture(three: Any, grid: GrassDensityGrid): Any {
  const texture = new three.DataTexture(
    grid.cells,
    grid.columns,
    grid.rows,
    three.RedFormat,
    three.UnsignedByteType,
  );
  texture.minFilter = three.NearestFilter;
  texture.magFilter = three.NearestFilter;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}
