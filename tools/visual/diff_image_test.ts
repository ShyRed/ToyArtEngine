/**
 * Diff artifacts (M03 contract §13.4): grayscale expected at 50 %, red at min(1, ΔE / 0.1) on
 * differing pixels, and the side-by-side compare strip.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { compareImages } from "./compare_images.ts";
import { compareStrip, diffImage, sideBySide } from "./diff_image.ts";
import { solidImage } from "./rgba_image.ts";
import { cloneImage, fillRect } from "./synthetic_images.ts";

const thresholds = {
  pixelDeltaE: 0.035,
  maxDiffFraction: 0.003,
  maxTileFraction: 0.06,
  maxMeanDeltaE: 0.006,
};

function pixel(image: { width: number; rgba: Uint8Array }, x: number, y: number) {
  const i = (y * image.width + x) * 4;
  return [...image.rgba.subarray(i, i + 4)];
}

Deno.test("unchanged pixels are gray at 50 %, strongly changed ones fully red", async () => {
  const expected = solidImage(64, 64, [0, 0, 0]);
  const actual = cloneImage(expected);
  fillRect(actual, { x: 20, y: 20, width: 10, height: 10 }, [255, 255, 255]);
  const result = await compareImages(expected, actual, thresholds);
  const diff = diffImage(expected, result, thresholds);
  assertEquals(pixel(diff, 2, 2), [128, 128, 128, 255]); // black at 50 % over white
  assertEquals(pixel(diff, 25, 25), [255, 0, 0, 255]);
});

Deno.test("the compare strip is expected | actual | diff", async () => {
  const expected = solidImage(640, 360, [200, 190, 170]);
  const actual = solidImage(640, 360, [190, 180, 160]);
  const result = await compareImages(expected, actual, thresholds);
  const strip = compareStrip(expected, actual, diffImage(expected, result, thresholds));
  assertEquals([strip.width, strip.height], [1920, 360]);
  assertEquals(pixel(strip, 10, 10), [200, 190, 170, 255]);
  assertEquals(pixel(strip, 650, 10), [190, 180, 160, 255]);
});

Deno.test("side by side rejects different heights", () => {
  assertThrows(
    () => sideBySide([solidImage(2, 2, [0, 0, 0]), solidImage(2, 3, [0, 0, 0])]),
    Error,
    "heights differ",
  );
});
