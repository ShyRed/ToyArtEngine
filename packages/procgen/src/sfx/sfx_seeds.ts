/**
 * The Seeds of SFX variants (M14 contract §9.2, §9.4): the runtime renders `SFX_VARIANTS` variants
 * of each preset with these Seeds, so every client hears the same set.
 *
 * @module
 */

// By file, not the `@toyart/core` barrel: the AudioWorklet bundle must not carry core ECS.
import { deriveSeed, type Seed } from "../../../core/src/random/derive_seed.ts";

/** The seed of variant `index` of `preset`: `deriveSeed(0, "sfx", presetName, index)`. */
export function sfxVariantSeed(presetName: string, index: number): Seed {
  return deriveSeed(0, "sfx", presetName, index);
}
