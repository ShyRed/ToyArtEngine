/**
 * QA-04 comparator (M03 contract §13.4, §16.0 sensitivity table): synthetic 640×360 images under
 * the committed manifest thresholds.
 *
 * @module
 */

import { assert, assertEquals, assertLess } from "@std/assert";
import { linearToSrgb, oklabToLinearSrgb, srgb8ToOklab } from "@toyart/style";
import { blurOklab, compareImages, DIFF_TILE_SIZE } from "./compare_images.ts";
import { solidImage } from "./rgba_image.ts";
import {
  cloneImage,
  fillRect,
  paintRing,
  type Rgb,
  stripes,
  withNoise,
} from "./synthetic_images.ts";
import { readVisualManifest } from "./visual_manifest.ts";

const manifest = await readVisualManifest(
  new URL("../../apps/sandbox/baselines/manifest.json", import.meta.url),
);
const thresholds = manifest.thresholds;
const WIDTH = 640;
const HEIGHT = 360;

const BACKGROUND: Rgb = [232, 220, 200];
const DISC: Rgb = [226, 120, 96];
/** About 0.42 OKLab L below the background. */
const DARK_RING: Rgb = [94, 88, 84];
/** About 0.34 OKLab L below the background (the Diorama outline color on felt). */
const OUTLINE_RING: Rgb = [117, 112, 108];

function lightness(color: Rgb): number {
  return srgb8ToOklab(color[0], color[1], color[2], [0, 0, 0])[0];
}

/** The lost-outline pair: a disc of radius 20 centered on the tile corner (32, 32). */
function discPair(ringWidth: number, ringColor: Rgb, opacity: number) {
  const center = { x: DIFF_TILE_SIZE, y: DIFF_TILE_SIZE };
  const withoutRing = solidImage(WIDTH, HEIGHT, BACKGROUND);
  paintRing(withoutRing, center, 0, 20, DISC);
  const withRing = cloneImage(withoutRing);
  paintRing(withRing, center, 20, 20 + ringWidth, ringColor, opacity);
  return { expected: withRing, actual: withoutRing };
}

Deno.test("identical buffers take the exact fast path", async () => {
  const image = stripes(WIDTH, HEIGHT, [BACKGROUND, DISC], 40);
  const result = await compareImages(image, cloneImage(image), thresholds);
  assertEquals(result.exact, true);
  assertEquals(result.pass, true);
  assertEquals(result.failure, null);
  assertEquals([result.diffFraction, result.maxTileFraction, result.meanDeltaE], [0, 0, 0]);
  assertEquals(result.deltaE.length, WIDTH * HEIGHT);
});

Deno.test("±1 LSB of seeded noise on every channel passes without the fast path", async () => {
  const image = stripes(WIDTH, HEIGHT, [BACKGROUND, DISC, [90, 140, 200]], 24);
  const result = await compareImages(image, withNoise(image, 7), thresholds);
  assertEquals(result.exact, false);
  assertEquals(result.pass, true, JSON.stringify({ ...result, deltaE: undefined }));
});

Deno.test("a lost 1.5 px outline fails the tile rule while the global fraction stays small", async () => {
  assert(Math.abs(lightness(BACKGROUND) - lightness(DARK_RING) - 0.4) < 0.05, "ring ΔL about 0.4");
  const { expected, actual } = discPair(1.5, DARK_RING, 1);
  const result = await compareImages(expected, actual, thresholds);
  assertLess(result.diffFraction, thresholds.maxDiffFraction);
  assertEquals(result.failure, "tiles");
  assertEquals(result.pass, false);
});

Deno.test("a lost 1 px outline at opacity 0.6 (the real capture width) fails", async () => {
  assert(
    Math.abs(lightness(BACKGROUND) - lightness(OUTLINE_RING) - 0.34) < 0.04,
    "ring ΔL about 0.34",
  );
  const { expected, actual } = discPair(1, OUTLINE_RING, 0.6);
  const result = await compareImages(expected, actual, thresholds);
  assertEquals(result.pass, false, JSON.stringify({ ...result, deltaE: undefined }));
});

/** Saturated patches (OKLCH C >= 0.12) and the same patches with chroma × 0.94. */
function saturationPair() {
  const colors: Rgb[] = [
    [220, 80, 60],
    [60, 150, 220],
    [70, 170, 80],
    [230, 180, 30],
    [170, 80, 200],
  ];
  const lab = [0, 0, 0];
  const linear = [0, 0, 0];
  const faded = colors.map((color): Rgb => {
    srgb8ToOklab(color[0], color[1], color[2], lab);
    assert(Math.hypot(lab[1], lab[2]) >= 0.12, `patch ${color} is saturated`);
    oklabToLinearSrgb(lab[0], lab[1] * 0.94, lab[2] * 0.94, linear);
    const encode = (v: number) => Math.round(Math.min(1, Math.max(0, linearToSrgb(v))) * 255);
    return [encode(linear[0]), encode(linear[1]), encode(linear[2])];
  });
  return {
    expected: stripes(WIDTH, HEIGHT, colors, 64),
    actual: stripes(WIDTH, HEIGHT, faded, 64),
  };
}

Deno.test("saturation × 0.94 in OKLab fails the mean rule with no pixel above the threshold", async () => {
  const { expected, actual } = saturationPair();
  const result = await compareImages(expected, actual, thresholds);
  assertEquals(result.failure, "mean");
  assertLess(result.maxDeltaE, thresholds.pixelDeltaE);
  assertEquals(result.diffFraction, 0);
});

Deno.test("one changed 2×2 speck passes", async () => {
  const image = solidImage(WIDTH, HEIGHT, BACKGROUND);
  const speck = cloneImage(image);
  fillRect(speck, { x: 300, y: 200, width: 2, height: 2 }, [20, 20, 20]);
  const result = await compareImages(image, speck, thresholds);
  assertEquals(result.exact, false);
  assertEquals(result.pass, true, JSON.stringify({ ...result, deltaE: undefined }));
});

Deno.test("a size mismatch fails with failure size and NaN numbers", async () => {
  const result = await compareImages(
    solidImage(WIDTH, HEIGHT, BACKGROUND),
    solidImage(WIDTH, HEIGHT - 1, BACKGROUND),
    thresholds,
  );
  assertEquals(result.failure, "size");
  assertEquals(result.pass, false);
  assert(Number.isNaN(result.diffFraction) && Number.isNaN(result.meanDeltaE));
});

Deno.test("the worst tile names the top-left pixel of the tile with the most differing pixels", async () => {
  const image = solidImage(WIDTH, HEIGHT, BACKGROUND);
  const changed = cloneImage(image);
  fillRect(changed, { x: 200, y: 100, width: 20, height: 20 }, [20, 20, 20]);
  const result = await compareImages(image, changed, thresholds);
  assertEquals(result.worstTile, { x: 192, y: 96 });
  assertEquals(result.failure, "tiles");
});

Deno.test("edge tiles use their real size", async () => {
  // 360 = 11 × 32 + 8: the bottom row of tiles is 8 px tall (32 × 8 = 256 pixels).
  const image = solidImage(WIDTH, HEIGHT, BACKGROUND);
  const changed = cloneImage(image);
  fillRect(changed, { x: 0, y: 354, width: 6, height: 6 }, [20, 20, 20]);
  const result = await compareImages(image, changed, { ...thresholds, maxTileFraction: 1 });
  let differing = 0;
  for (let y = 352; y < HEIGHT; y++) {
    for (let x = 0; x < DIFF_TILE_SIZE; x++) {
      if (result.deltaE[y * WIDTH + x] > thresholds.pixelDeltaE) differing++;
    }
  }
  assertEquals(result.maxTileFraction, differing / (DIFF_TILE_SIZE * 8));
  assertEquals(result.worstTile, { x: 0, y: 352 });
});

Deno.test("the blur is the separable [1, 2, 1] / 4 kernel with clamped edges", () => {
  // One row of 3 pixels, L channel 0, 4, 0: horizontal (0+0+4)/4=1, (0+8+0)/4=2, 1; vertical
  // clamps to the same row, so it keeps the values.
  const lab = new Float64Array([0, 0, 0, 4, 0, 0, 0, 0, 0]);
  const out = blurOklab(lab, 3, 1);
  assertEquals([out[0], out[3], out[6]], [1, 2, 1]);
});

Deno.test("comparisons are deterministic", async () => {
  const { expected, actual } = discPair(1.5, DARK_RING, 1);
  const first = await compareImages(expected, actual, thresholds);
  const second = await compareImages(expected, actual, thresholds);
  assertEquals(first.deltaE, second.deltaE);
  assertEquals(first.maxTileFraction, second.maxTileFraction);
});
