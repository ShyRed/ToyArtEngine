/**
 * Silhouette helpers of `assets.e2e.ts` (M04 §17.4 step 1): find where an Entity is drawn by
 * comparing a capture with the Entity shown against one with it hidden, and measure whether its
 * silhouette edge carries a dark outline. Needed because `screenRect` measures mesh geometry and a
 * `model` slot is a group of primitives. Pure functions over RGBA; not a test file (no `_test` or
 * `.e2e` suffix); `silhouette_test.ts` tests them.
 *
 * @module
 */

import type { RgbaImage } from "../../../tools/visual/rgba_image.ts";
import { lightnessPlane, type ProbeRect } from "./checklist_probes.ts";

/** Per-channel difference (0–255) above which a pixel counts as changed. */
export const CHANGED_CHANNEL_DELTA = 24;

/** Which pixels differ between two equally sized captures (1 = changed). */
export function changedMask(shown: RgbaImage, hidden: RgbaImage): Uint8Array {
  if (shown.width !== hidden.width || shown.height !== hidden.height) {
    throw new Error(
      `capture sizes differ: ${shown.width}×${shown.height} vs ${hidden.width}×${hidden.height}`,
    );
  }
  const mask = new Uint8Array(shown.width * shown.height);
  for (let p = 0; p < mask.length; p++) {
    const i = p * 4;
    const delta = Math.max(
      Math.abs(shown.rgba[i] - hidden.rgba[i]),
      Math.abs(shown.rgba[i + 1] - hidden.rgba[i + 1]),
      Math.abs(shown.rgba[i + 2] - hidden.rgba[i + 2]),
    );
    mask[p] = delta > CHANGED_CHANNEL_DELTA ? 1 : 0;
  }
  return mask;
}

/** Bounding box of the set pixels of `mask` (`width` wide), or null when none is set. */
export function maskBounds(mask: Uint8Array, width: number): ProbeRect | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let p = 0; p < mask.length; p++) {
    if (mask[p] === 0) continue;
    const x = p % width, y = Math.floor(p / width);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return minX === Infinity
    ? null
    : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** What {@link silhouetteEdge} measured. */
export interface SilhouetteEdge {
  /** Edge pixels measured (set mask pixels with an unset 4-neighbor, in the top part of the box). */
  readonly pixels: number;
  /** Share of them at least `minDarkening` darker (OKLab L) than the background behind them. */
  readonly darkShare: number;
}

/**
 * The silhouette edge of the changed region: its set pixels with an unset 4-neighbor, restricted
 * to the top `topShare` of its bounding box (the part above the contact shadow), each compared in
 * OKLab L between the shown capture and the background (the hidden capture). An inverted-hull
 * outline makes most edge pixels clearly darker than what lies behind them.
 */
export function silhouetteEdge(
  shown: RgbaImage,
  hidden: RgbaImage,
  mask: Uint8Array,
  options: { readonly topShare?: number; readonly minDarkening?: number } = {},
): SilhouetteEdge {
  const bounds = maskBounds(mask, shown.width);
  if (bounds === null) return { pixels: 0, darkShare: 0 };
  const topShare = options.topShare ?? 0.6;
  const minDarkening = options.minDarkening ?? 0.1;
  const shownL = lightnessPlane(shown);
  const hiddenL = lightnessPlane(hidden);
  const width = shown.width;
  const lastRow = bounds.y + Math.max(1, Math.round(bounds.height * topShare));
  const isSet = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < shown.height && mask[y * width + x] === 1;
  let pixels = 0;
  let dark = 0;
  for (let y = bounds.y; y < lastRow; y++) {
    for (let x = bounds.x; x < bounds.x + bounds.width; x++) {
      if (!isSet(x, y)) continue;
      if (isSet(x - 1, y) && isSet(x + 1, y) && isSet(x, y - 1) && isSet(x, y + 1)) continue;
      pixels++;
      const p = y * width + x;
      if (hiddenL[p] - shownL[p] >= minDarkening) dark++;
    }
  }
  return { pixels, darkShare: pixels === 0 ? 0 : dark / pixels };
}
