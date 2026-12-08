/**
 * Impostor atlases (REN-39; M21 contract §13): one render target per species holding
 * `IMPOSTOR_GRID × IMPOSTOR_GRID` views of `impostorViewSize` px cells (RGBA8: lit colour, alpha
 * coverage). Cell `row * IMPOSTOR_GRID + column` sits at pixel (column · size, row · size) from
 * the atlas's lower-left corner, the convention of render-target viewports and texture UVs.
 *
 * @module
 */

import { IMPOSTOR_GRID } from "../../impostors/impostor_views.ts";
import type { Any } from "../grass/grass_material.ts";

/** A cell's viewport in atlas pixels. */
export interface AtlasCellRect {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** The viewport of `cell` in an atlas of `viewSize` px cells. */
export function atlasCellRect(cell: number, viewSize: number): AtlasCellRect {
  const column = cell % IMPOSTOR_GRID;
  const row = (cell - column) / IMPOSTOR_GRID;
  return { x: column * viewSize, y: row * viewSize, size: viewSize };
}

/** Atlas edge in pixels. */
export function atlasSize(viewSize: number): number {
  return IMPOSTOR_GRID * viewSize;
}

/** GPU bytes of one RGBA8 atlas. */
export function atlasBytes(viewSize: number): number {
  const edge = atlasSize(viewSize);
  return edge * edge * 4;
}

/** A new RGBA8 atlas render target (linear filtering, no mipmaps, no depth texture). */
export function createImpostorAtlas(three: Any, viewSize: number): Any {
  const edge = atlasSize(viewSize);
  const target = new three.RenderTarget(edge, edge, {
    type: three.UnsignedByteType,
    format: three.RGBAFormat,
    depthBuffer: true,
    generateMipmaps: false,
    minFilter: three.LinearFilter,
    magFilter: three.LinearFilter,
  });
  target.texture.name = "toyart:impostorAtlas";
  return target;
}
