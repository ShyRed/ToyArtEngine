/**
 * Draws the Art Review sheet (M21 contract §17.3) from a {@link SheetLayout}: a dark background,
 * the column headers, every cell's capture scaled into its rectangle (box filter), and the label
 * strips; a cell without a capture is a grey panel with the reason ("missing", "failed"). Pure.
 *
 * @module
 */

import { type RgbaImage, solidImage } from "../visual/rgba_image.ts";
import { drawText, fitText } from "./bitmap_font.ts";
import {
  LABEL_STRIP_PX,
  SHEET_LABEL_SCALE,
  type SheetCellRect,
  type SheetLayout,
} from "./sheet_layout.ts";

/** Sheet colours. */
export const SHEET_BACKGROUND: readonly [number, number, number] = [32, 30, 36];
export const SHEET_TEXT: readonly [number, number, number] = [240, 236, 228];
export const SHEET_LABEL_STRIP: readonly [number, number, number] = [52, 49, 58];
export const SHEET_EMPTY_CELL: readonly [number, number, number] = [86, 82, 92];

/** What a cell shows: a capture, or a reason it has none. */
export type CellContent = RgbaImage | { readonly reason: string };

/** `image` resized to `width × height` (box filter when shrinking, nearest when growing). */
export function scaleImage(image: RgbaImage, width: number, height: number): RgbaImage {
  const out = new Uint8Array(width * height * 4);
  const sx = image.width / width;
  const sy = image.height / height;
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.min(image.height, Math.floor((y + 1) * sy)));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.min(image.width, Math.floor((x + 1) * sx)));
      const sum = [0, 0, 0, 0];
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * image.width + xx) * 4;
          for (let c = 0; c < 4; c++) sum[c] += image.rgba[i + c];
        }
      }
      const count = (y1 - y0) * (x1 - x0);
      const o = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) out[o + c] = Math.round(sum[c] / count);
    }
  }
  return { width, height, rgba: out };
}

/** Copies `source` into `target` with its top-left at (`x`, `y`), clipped, alpha forced to 255. */
export function blit(target: RgbaImage, source: RgbaImage, x: number, y: number): void {
  for (let row = 0; row < source.height; row++) {
    const ty = y + row;
    if (ty < 0 || ty >= target.height) continue;
    for (let column = 0; column < source.width; column++) {
      const tx = x + column;
      if (tx < 0 || tx >= target.width) continue;
      const s = (row * source.width + column) * 4;
      const t = (ty * target.width + tx) * 4;
      target.rgba[t] = source.rgba[s];
      target.rgba[t + 1] = source.rgba[s + 1];
      target.rgba[t + 2] = source.rgba[s + 2];
      target.rgba[t + 3] = 255;
    }
  }
}

/** Fills a rectangle with one opaque colour, clipped. */
export function fillRect(
  target: RgbaImage,
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  color: readonly [number, number, number],
): void {
  blit(target, solidImage(rect.width, rect.height, color), rect.x, rect.y);
}

/** Draws one cell: its capture or its reason, then its label strip. */
function drawCell(sheet: RgbaImage, cell: SheetCellRect, content: CellContent): void {
  if ("reason" in content) {
    fillRect(sheet, cell, SHEET_EMPTY_CELL);
    const text = fitText(content.reason.toUpperCase(), cell.width - 16, SHEET_LABEL_SCALE);
    drawText(sheet, text, cell.x + 8, cell.y + 8, SHEET_TEXT, SHEET_LABEL_SCALE);
  } else {
    const fitted = content.width === cell.width && content.height === cell.height
      ? content
      : scaleImage(content, cell.width, cell.height);
    blit(sheet, fitted, cell.x, cell.y);
  }
  fillRect(
    sheet,
    { x: cell.x, y: cell.labelY, width: cell.width, height: LABEL_STRIP_PX },
    SHEET_LABEL_STRIP,
  );
  const label = fitText(cell.label.text.toUpperCase(), cell.width - 8, SHEET_LABEL_SCALE);
  drawText(sheet, label, cell.label.x, cell.label.y, SHEET_TEXT, SHEET_LABEL_SCALE);
}

/** The whole sheet: background, headers and every cell with `contentOf(cell)`. */
export function composeSheet(
  layout: SheetLayout,
  contentOf: (cell: SheetCellRect) => CellContent,
): RgbaImage {
  const sheet = solidImage(layout.width, layout.height, SHEET_BACKGROUND);
  for (const header of layout.header) {
    const text = fitText(header.text.toUpperCase(), layout.cellWidth, SHEET_LABEL_SCALE);
    drawText(sheet, text, header.x, header.y, SHEET_TEXT, SHEET_LABEL_SCALE);
  }
  for (const cell of layout.cells) drawCell(sheet, cell, contentOf(cell));
  return sheet;
}
