/**
 * The Texture Bake GPU budget of a Level (M21 §11.2, TAE2024), pure: when the bakes in use need
 * more than `textureBakeGpuBytes`, the largest bakes are halved, one step at a time, until they
 * fit. No bake is dropped; none goes below {@link MIN_BAKE_SIZE_PX}.
 *
 * @module
 */

import { bakeGpuBytes } from "./bake_textures.ts";

/** Smallest size a halved bake may reach. */
export const MIN_BAKE_SIZE_PX = 64;

/** The outcome of {@link fitBakeBudget}. */
export interface BakeBudgetFit {
  /** The size of each bake, in the order given. */
  readonly sizes: readonly number[];
  /** GPU bytes before halving. */
  readonly requestedBytes: number;
  /** GPU bytes after halving (may still exceed the cap when every bake is at the minimum). */
  readonly fittedBytes: number;
  /** True when at least one bake was halved. */
  readonly halved: boolean;
}

/** Sizes for bakes that each want `requested[i]` pixels, within `capBytes` (see the module doc). */
export function fitBakeBudget(requested: readonly number[], capBytes: number): BakeBudgetFit {
  const sizes = [...requested];
  const requestedBytes = sizes.reduce((sum, size) => sum + bakeGpuBytes(size), 0);
  let total = requestedBytes;
  let halved = false;
  while (total > capBytes) {
    let largest = -1;
    for (let i = 0; i < sizes.length; i++) {
      if (sizes[i] > MIN_BAKE_SIZE_PX && (largest < 0 || sizes[i] > sizes[largest])) largest = i;
    }
    if (largest < 0) break;
    total -= bakeGpuBytes(sizes[largest]) - bakeGpuBytes(sizes[largest] / 2);
    sizes[largest] /= 2;
    halved = true;
  }
  return { sizes, requestedBytes, fittedBytes: total, halved };
}
