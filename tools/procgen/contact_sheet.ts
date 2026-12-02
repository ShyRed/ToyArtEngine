/**
 * Contact sheets of the procgen preview (DEV-24, M11 §14.1): `count` cells of equal size in a
 * near-square grid, row-major, separated by a thin gutter.
 *
 * @module
 */

import type { RgbaImage } from "../visual/rgba_image.ts";

/** Gutter between cells and around the sheet, pixels. TUNED. */
export const SHEET_GUTTER = 2;

/** Columns and rows of a near-square grid holding `count` cells (columns ≥ rows). */
export function sheetGrid(count: number): { readonly columns: number; readonly rows: number } {
  const columns = Math.max(1, Math.ceil(Math.sqrt(count)));
  return { columns, rows: Math.max(1, Math.ceil(count / columns)) };
}

/**
 * Lays `cells` (all `cellSize` px squares) out in a near-square grid on a `gutter`-colored
 * background (sRGB bytes); empty grid slots stay gutter-colored.
 */
export function contactSheet(
  cells: readonly RgbaImage[],
  cellSize: number,
  gutter: readonly [number, number, number],
): RgbaImage {
  const { columns, rows } = sheetGrid(cells.length);
  const width = columns * cellSize + (columns + 1) * SHEET_GUTTER;
  const height = rows * cellSize + (rows + 1) * SHEET_GUTTER;
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = gutter[0];
    rgba[i + 1] = gutter[1];
    rgba[i + 2] = gutter[2];
    rgba[i + 3] = 255;
  }
  cells.forEach((cell, index) => {
    if (cell.width !== cellSize || cell.height !== cellSize) {
      throw new Error(`contact sheet: cell ${index} is ${cell.width} x ${cell.height}`);
    }
    const left = SHEET_GUTTER + (index % columns) * (cellSize + SHEET_GUTTER);
    const top = SHEET_GUTTER + Math.floor(index / columns) * (cellSize + SHEET_GUTTER);
    for (let y = 0; y < cellSize; y++) {
      const source = cell.rgba.subarray(y * cellSize * 4, (y + 1) * cellSize * 4);
      rgba.set(source, ((top + y) * width + left) * 4);
    }
  });
  return { width, height, rgba };
}
