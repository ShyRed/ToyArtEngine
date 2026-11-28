/**
 * Checklist pixel probes of QA-04 (M03 contract §13.4, §16.1 "Checklist automation"): pure
 * functions over a capture's RGBA plus `__toyart.screenRect` results. `visual.e2e.ts` runs them on
 * every `match` case; a failing probe fails the case and is listed in `report.json`.
 *
 * | Probe          | Rule                                                                   | Checklist item |
 * | -------------- | ---------------------------------------------------------------------- | -------------- |
 * | `noPureBlack`  | 0.1th percentile of OKLab L over all pixels ≥ 0.215                    | 4              |
 * | `heroReadable` | ΔL ≥ 0.15 between the hero's core and its surround, or a dark ring     | 6              |
 * | `gearReadable` | the same for the gear                                                  | 6              |
 *
 * `noPureBlack` reads the 640×360 baseline capture. The readability probes read a capture at the
 * art-style reference size ({@link READABILITY_CAPTURE}, 1920×1080), where outline widths are
 * defined (art-style README screen-size rule): at 640×360 every outline is floored to 1 px and
 * antialiasing halves it, so an outline that reads at the reference size cannot be judged there.
 *
 * Geometry (lengths at 640×360, scaled with the capture height by {@link probeScale}).
 * `screenRect` is the projected bounding box, not the silhouette, so its corners show background:
 *
 * - **surround**: every pixel at a Chebyshev distance of 1 to 8 px outside the rect;
 * - **core**: the rect's central half in each axis (inside the silhouette of a compact toy);
 * - **ring**: every row and column through the core is a *crossing*, from 3 px outside the rect to
 *   the core's edge, on both sides, so the silhouette edge lies on it. The darkest pixel of a
 *   crossing is the outline or contact shadow when there is one; ring = surround − the median of
 *   the crossing minima, so a ring must run along most of the silhouette (one shaded side is not
 *   a ring).
 *
 * Everything is clipped to the image. Not a test file (no `_test`/`.e2e` suffix);
 * `checklist_probes_test.ts` tests it.
 *
 * @module
 */

import { srgb8ToOklab } from "@toyart/style";
import type { RgbaImage } from "../../../tools/visual/rgba_image.ts";

/** A probe's outcome, as stored in report.json. */
export interface ProbeResult {
  readonly name: string;
  readonly pass: boolean;
  /** The measured number (percentile L, or the larger of the two ΔL margins). */
  readonly value: number;
  readonly detail: string;
}

/** A screen rectangle in capture pixels, top-left origin (the `screenRect` shape). */
export interface ProbeRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Checklist item 4's minimum L (0.22) minus 8-bit quantization. */
export const NO_PURE_BLACK_MIN_L = 0.215;
/** The percentile `noPureBlack` reads (0.1th). */
export const NO_PURE_BLACK_PERCENTILE = 0.001;
/** Checklist item 6: minimum lightness contrast. */
export const READABLE_MIN_DELTA_L = 0.15;
/** Width of the surround ring, in pixels at 640×360. */
export const SURROUND_PX = 8;
/** How far outside the rect a crossing starts, in pixels at 640×360. */
export const RING_REACH_PX = 3;
/** The capture the readability probes read: the art-style reference screen size. */
export const READABILITY_CAPTURE = { width: 1920, height: 1080 } as const;

/** Probe lengths scale with the capture height: 1 at 360 p, 3 at 1080 p. */
export function probeScale(image: { readonly height: number }): number {
  return Math.max(1, Math.round(image.height / 360));
}

/** OKLab L of every pixel. */
export function lightnessPlane(image: RgbaImage): Float32Array {
  const count = image.width * image.height;
  const plane = new Float32Array(count);
  const lab = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    srgb8ToOklab(image.rgba[i * 4], image.rgba[i * 4 + 1], image.rgba[i * 4 + 2], lab);
    plane[i] = lab[0];
  }
  return plane;
}

/** Checklist item 4: the 0.1th percentile of OKLab L is at least 0.215. */
export function noPureBlack(image: RgbaImage): ProbeResult {
  const sorted = lightnessPlane(image).sort();
  const index = Math.min(sorted.length - 1, Math.floor(sorted.length * NO_PURE_BLACK_PERCENTILE));
  const value = sorted[index];
  const pass = value >= NO_PURE_BLACK_MIN_L;
  return {
    name: "noPureBlack",
    pass,
    value,
    detail: `0.1th percentile L ${value.toFixed(3)} ${pass ? ">=" : "<"} ${NO_PURE_BLACK_MIN_L}`,
  };
}

/** Mean L over pixels whose Chebyshev distance outside `rect` is in [from, to] (0 = inside). */
function meanAtDistance(
  plane: Float32Array,
  image: RgbaImage,
  rect: ProbeRect,
  from: number,
  to: number,
): number {
  const x0 = Math.max(0, Math.floor(rect.x) - to);
  const y0 = Math.max(0, Math.floor(rect.y) - to);
  const x1 = Math.min(image.width, Math.ceil(rect.x + rect.width) + to);
  const y1 = Math.min(image.height, Math.ceil(rect.y + rect.height) + to);
  const left = Math.floor(rect.x);
  const top = Math.floor(rect.y);
  const right = Math.ceil(rect.x + rect.width) - 1;
  const bottom = Math.ceil(rect.y + rect.height) - 1;
  let sum = 0;
  let count = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const dx = x < left ? left - x : x > right ? x - right : 0;
      const dy = y < top ? top - y : y > bottom ? y - bottom : 0;
      const distance = Math.max(dx, dy);
      if (distance < from || distance > to) continue;
      sum += plane[y * image.width + x];
      count++;
    }
  }
  return count === 0 ? NaN : sum / count;
}

/** Pixel bounds (inclusive) of a rect's core: its central half in each axis. */
function coreBounds(rect: ProbeRect) {
  const left = Math.floor(rect.x + rect.width / 4);
  const top = Math.floor(rect.y + rect.height / 4);
  return {
    left,
    top,
    right: Math.max(left, Math.ceil(rect.x + (rect.width * 3) / 4) - 1),
    bottom: Math.max(top, Math.ceil(rect.y + (rect.height * 3) / 4) - 1),
  };
}

/** Mean L of the rect's core. */
function coreMean(plane: Float32Array, image: RgbaImage, rect: ProbeRect): number {
  const core = coreBounds(rect);
  let sum = 0;
  let count = 0;
  for (let y = core.top; y <= core.bottom; y++) {
    for (let x = core.left; x <= core.right; x++) {
      sum += plane[y * image.width + x];
      count++;
    }
  }
  return sum / count;
}

/**
 * The darkest L of every crossing (see the module doc): each row through the core from `reach` px
 * left of the rect to the core's left edge and from the core's right edge to `reach` px right of
 * the rect, then the same for each column. Crossings are clipped to the image.
 */
function crossingMinima(
  plane: Float32Array,
  image: RgbaImage,
  rect: ProbeRect,
  reach: number,
): number[] {
  const core = coreBounds(rect);
  const outerLeft = Math.max(0, Math.floor(rect.x) - reach);
  const outerRight = Math.min(image.width - 1, Math.ceil(rect.x + rect.width) - 1 + reach);
  const outerTop = Math.max(0, Math.floor(rect.y) - reach);
  const outerBottom = Math.min(image.height - 1, Math.ceil(rect.y + rect.height) - 1 + reach);
  const at = (x: number, y: number) => plane[y * image.width + x];
  const minima: number[] = [];
  for (let y = core.top; y <= core.bottom; y++) {
    let left = Infinity;
    for (let x = outerLeft; x <= core.left; x++) left = Math.min(left, at(x, y));
    let right = Infinity;
    for (let x = core.right; x <= outerRight; x++) right = Math.min(right, at(x, y));
    minima.push(left, right);
  }
  for (let x = core.left; x <= core.right; x++) {
    let top = Infinity;
    for (let y = outerTop; y <= core.top; y++) top = Math.min(top, at(x, y));
    let bottom = Infinity;
    for (let y = core.bottom; y <= outerBottom; y++) bottom = Math.min(bottom, at(x, y));
    minima.push(top, bottom);
  }
  return minima;
}

function median(values: readonly number[]): number {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Checklist item 6 for one Entity: the mean L of the rect's core differs from its surround by at
 * least 0.15, or a dark ring runs along its silhouette (the median crossing minimum is at least
 * 0.15 darker than the surround); see the module doc. `rect` null (no render object) or off
 * screen fails.
 */
export function readableAgainstSurround(
  name: string,
  image: RgbaImage,
  rect: ProbeRect | null,
  plane: Float32Array = lightnessPlane(image),
): ProbeResult {
  const visible = rect !== null && rect.width > 0 && rect.height > 0 &&
    rect.x < image.width && rect.y < image.height && rect.x + rect.width > 0 &&
    rect.y + rect.height > 0;
  if (!visible) {
    return {
      name,
      pass: false,
      value: NaN,
      detail: `not on screen (rect ${JSON.stringify(rect)})`,
    };
  }
  const scale = probeScale(image);
  const clipped = clipRect(rect, image);
  const inside = coreMean(plane, image, clipped);
  const surround = meanAtDistance(plane, image, clipped, 1, SURROUND_PX * scale);
  if (Number.isNaN(surround)) {
    return { name, pass: false, value: NaN, detail: "the rect covers the whole capture" };
  }
  const edge = median(crossingMinima(plane, image, clipped, RING_REACH_PX * scale));
  const contrast = Math.abs(inside - surround);
  const ring = surround - edge;
  const pass = contrast >= READABLE_MIN_DELTA_L || ring >= READABLE_MIN_DELTA_L;
  const where = `${clipped.width.toFixed(0)}×${clipped.height.toFixed(0)} at (${
    clipped.x.toFixed(0)
  }, ${clipped.y.toFixed(0)}) of ${image.width}×${image.height}`;
  return {
    name,
    pass,
    value: Math.max(contrast, ring),
    detail: `core L ${inside.toFixed(3)}, surround L ${surround.toFixed(3)} (ΔL ${
      contrast.toFixed(3)
    }), edge L ${edge.toFixed(3)} (ring ${
      ring.toFixed(3)
    }); need ${READABLE_MIN_DELTA_L}; rect ${where}`,
  };
}

function clipRect(rect: ProbeRect, image: RgbaImage): ProbeRect {
  const x = Math.max(0, rect.x);
  const y = Math.max(0, rect.y);
  return {
    x,
    y,
    width: Math.min(image.width, rect.x + rect.width) - x,
    height: Math.min(image.height, rect.y + rect.height) - y,
  };
}

/**
 * Every checklist probe of one case: `noPureBlack` on the baseline capture, `heroReadable` and
 * `gearReadable` on the reference-size capture `readability` (the rects are in its pixels; it
 * defaults to the baseline capture).
 */
export function runChecklistProbes(
  image: RgbaImage,
  rects: { readonly hero: ProbeRect | null; readonly gear: ProbeRect | null },
  readability: RgbaImage = image,
): ProbeResult[] {
  const plane = lightnessPlane(readability);
  return [
    noPureBlack(image),
    readableAgainstSurround("heroReadable", readability, rects.hero, plane),
    readableAgainstSurround("gearReadable", readability, rects.gear, plane),
  ];
}
