/**
 * The QA-04 image comparator (M03 contract §13.4, ADR 0037). Pure TypeScript, deterministic, no
 * GPU. The algorithm is fixed; changing it is a baseline-format change (regenerate the baselines in
 * the same PR):
 *
 * 1. size check → `failure: "size"`;
 * 2. exact fast path: equal SHA-256 of both buffers → `exact: true`, pass;
 * 3. every pixel (alpha ignored) sRGB8 → OKLab with `@toyart/style`'s `srgb8ToOklab`;
 * 4. blur the L, a and b planes of both images with the separable 3×3 binomial kernel
 *    `[1, 2, 1] / 4` (edges clamp), which forgives one-pixel anti-aliasing jitter without hiding a
 *    lost 1–2 px outline;
 * 5. `ΔE = sqrt(ΔL² + Δa² + Δb²)` per pixel; a pixel differs when `ΔE > pixelDeltaE`;
 * 6. `diffFraction`, the worst non-overlapping 32×32 tile (edge tiles use their real size) and the
 *    mean ΔE;
 * 7. `pass` when all three rules hold; `failure` names the first failing one (pixels, tiles, mean).
 *
 * @module
 */

import { srgb8ToOklab } from "@toyart/style";
import { assertRgbaImage, type RgbaImage } from "./rgba_image.ts";
import type { DiffThresholds } from "./visual_manifest.ts";

export type { RgbaImage } from "./rgba_image.ts";

/** Edge length of the tiles of the tile rule, in pixels. */
export const DIFF_TILE_SIZE = 32;

/** What {@link compareImages} found. */
export interface DiffResult {
  readonly pass: boolean;
  /** True when both buffers are byte-identical (SHA-256); all numbers are then 0. */
  readonly exact: boolean;
  readonly diffFraction: number;
  readonly maxTileFraction: number;
  /** Top-left pixel of the worst 32×32 tile. */
  readonly worstTile: { readonly x: number; readonly y: number };
  readonly meanDeltaE: number;
  readonly maxDeltaE: number;
  /** Per-pixel blurred ΔE (width × height), for the diff image. */
  readonly deltaE: Float32Array;
  /** First failing rule; "size" when dimensions differ (numbers are then NaN). */
  readonly failure: null | "size" | "pixels" | "tiles" | "mean";
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Interleaved OKLab (L, a, b per pixel) of an RGBA8 image; alpha is ignored. */
export function imageToOklab(image: RgbaImage): Float64Array {
  const count = image.width * image.height;
  const lab = new Float64Array(count * 3);
  const { rgba } = image;
  for (let i = 0; i < count; i++) {
    srgb8ToOklab(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], lab, i * 3);
  }
  return lab;
}

/** Separable `[1, 2, 1] / 4` blur of each of the 3 interleaved planes, edges clamped. */
export function blurOklab(lab: Float64Array, width: number, height: number): Float64Array {
  const horizontal = new Float64Array(lab.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const left = (y * width + Math.max(0, x - 1)) * 3;
      const center = (y * width + x) * 3;
      const right = (y * width + Math.min(width - 1, x + 1)) * 3;
      for (let c = 0; c < 3; c++) {
        horizontal[center + c] = (lab[left + c] + 2 * lab[center + c] + lab[right + c]) / 4;
      }
    }
  }
  const out = new Float64Array(lab.length);
  for (let y = 0; y < height; y++) {
    const up = Math.max(0, y - 1) * width;
    const row = y * width;
    const down = Math.min(height - 1, y + 1) * width;
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) {
        out[(row + x) * 3 + c] = (horizontal[(up + x) * 3 + c] +
          2 * horizontal[(row + x) * 3 + c] + horizontal[(down + x) * 3 + c]) / 4;
      }
    }
  }
  return out;
}

function sizeFailure(): DiffResult {
  return {
    pass: false,
    exact: false,
    diffFraction: NaN,
    maxTileFraction: NaN,
    worstTile: { x: NaN, y: NaN },
    meanDeltaE: NaN,
    maxDeltaE: NaN,
    deltaE: new Float32Array(0),
    failure: "size",
  };
}

/** The worst tile's differing fraction and its top-left pixel. */
function worstTileOf(
  differs: Uint8Array,
  width: number,
  height: number,
): { fraction: number; x: number; y: number } {
  let worst = { fraction: 0, x: 0, y: 0 };
  for (let ty = 0; ty < height; ty += DIFF_TILE_SIZE) {
    for (let tx = 0; tx < width; tx += DIFF_TILE_SIZE) {
      const tileWidth = Math.min(DIFF_TILE_SIZE, width - tx);
      const tileHeight = Math.min(DIFF_TILE_SIZE, height - ty);
      let count = 0;
      for (let y = ty; y < ty + tileHeight; y++) {
        for (let x = tx; x < tx + tileWidth; x++) count += differs[y * width + x];
      }
      const fraction = count / (tileWidth * tileHeight);
      if (fraction > worst.fraction) worst = { fraction, x: tx, y: ty };
    }
  }
  return worst;
}

/** Compare `actual` with `expected` under `thresholds`. Deterministic and pure. */
export async function compareImages(
  expected: RgbaImage,
  actual: RgbaImage,
  thresholds: DiffThresholds,
): Promise<DiffResult> {
  assertRgbaImage(expected, "expected image");
  assertRgbaImage(actual, "actual image");
  if (expected.width !== actual.width || expected.height !== actual.height) return sizeFailure();
  const { width, height } = expected;
  const count = width * height;
  if ((await sha256Hex(expected.rgba)) === (await sha256Hex(actual.rgba))) {
    return {
      pass: true,
      exact: true,
      diffFraction: 0,
      maxTileFraction: 0,
      worstTile: { x: 0, y: 0 },
      meanDeltaE: 0,
      maxDeltaE: 0,
      deltaE: new Float32Array(count),
      failure: null,
    };
  }
  const a = blurOklab(imageToOklab(expected), width, height);
  const b = blurOklab(imageToOklab(actual), width, height);
  const deltaE = new Float32Array(count);
  const differs = new Uint8Array(count);
  let differing = 0;
  let sum = 0;
  let max = 0;
  for (let i = 0; i < count; i++) {
    const dl = a[i * 3] - b[i * 3];
    const da = a[i * 3 + 1] - b[i * 3 + 1];
    const db = a[i * 3 + 2] - b[i * 3 + 2];
    const value = Math.sqrt(dl * dl + da * da + db * db);
    deltaE[i] = value;
    sum += value;
    if (value > max) max = value;
    if (value > thresholds.pixelDeltaE) {
      differs[i] = 1;
      differing++;
    }
  }
  const diffFraction = differing / count;
  const tile = worstTileOf(differs, width, height);
  const meanDeltaE = sum / count;
  const failure = diffFraction > thresholds.maxDiffFraction
    ? "pixels"
    : tile.fraction > thresholds.maxTileFraction
    ? "tiles"
    : meanDeltaE > thresholds.maxMeanDeltaE
    ? "mean"
    : null;
  return {
    pass: failure === null,
    exact: false,
    diffFraction,
    maxTileFraction: tile.fraction,
    worstTile: { x: tile.x, y: tile.y },
    meanDeltaE,
    maxDeltaE: max,
    deltaE,
    failure,
  };
}
