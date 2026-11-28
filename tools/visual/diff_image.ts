/**
 * Diff artifacts of a QA-04 comparison (M03 contract §13.4):
 *
 * - `diff.png`: the expected image in grayscale at 50 % with `rgb(255, 0, 0)` laid over every
 *   differing pixel at `min(1, ΔE / 0.1)` opacity;
 * - `compare.png`: expected | actual | diff side by side (1920 × 360 for 640 × 360 captures).
 *
 * @module
 */

import type { DiffResult } from "./compare_images.ts";
import { assertRgbaImage, type RgbaImage } from "./rgba_image.ts";
import type { DiffThresholds } from "./visual_manifest.ts";

/** ΔE at which a differing pixel is drawn fully red. */
export const DIFF_FULL_RED_DELTA_E = 0.1;

/** The diff image of `result` over `expected` (same size). */
export function diffImage(
  expected: RgbaImage,
  result: DiffResult,
  thresholds: DiffThresholds,
): RgbaImage {
  assertRgbaImage(expected, "diff image");
  const { width, height } = expected;
  const count = width * height;
  if (result.deltaE.length !== count) {
    throw new Error(
      `diff image: the comparison has ${result.deltaE.length} ΔE values, expected ${count}`,
    );
  }
  const rgba = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    const r = expected.rgba[i * 4];
    const g = expected.rgba[i * 4 + 1];
    const b = expected.rgba[i * 4 + 2];
    // Rec. 709 luma of the 8-bit values, at 50 % over white.
    const gray = 127.5 + (0.2126 * r + 0.7152 * g + 0.0722 * b) / 2;
    const deltaE = result.deltaE[i];
    const red = deltaE > thresholds.pixelDeltaE ? Math.min(1, deltaE / DIFF_FULL_RED_DELTA_E) : 0;
    rgba[i * 4] = Math.round(gray + (255 - gray) * red);
    rgba[i * 4 + 1] = Math.round(gray * (1 - red));
    rgba[i * 4 + 2] = Math.round(gray * (1 - red));
    rgba[i * 4 + 3] = 255;
  }
  return { width, height, rgba };
}

/** Images of equal height placed left to right. */
export function sideBySide(images: readonly RgbaImage[]): RgbaImage {
  if (images.length === 0) throw new Error("sideBySide: no images");
  const height = images[0].height;
  for (const image of images) {
    assertRgbaImage(image, "sideBySide");
    if (image.height !== height) {
      throw new Error(`sideBySide: heights differ (${image.height} vs ${height})`);
    }
  }
  const width = images.reduce((sum, image) => sum + image.width, 0);
  const rgba = new Uint8Array(width * height * 4);
  let left = 0;
  for (const image of images) {
    for (let y = 0; y < height; y++) {
      const row = image.rgba.subarray(y * image.width * 4, (y + 1) * image.width * 4);
      rgba.set(row, (y * width + left) * 4);
    }
    left += image.width;
  }
  return { width, height, rgba };
}

/** `compare.png`: expected | actual | diff. */
export function compareStrip(expected: RgbaImage, actual: RgbaImage, diff: RgbaImage): RgbaImage {
  return sideBySide([expected, actual, diff]);
}
