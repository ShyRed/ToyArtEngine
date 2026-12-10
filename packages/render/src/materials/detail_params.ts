/**
 * Detail recipe parameters (PROC-12, M03 contract §6.4). Pure.
 *
 * Each Material Family has a fixed detail recipe (`FAMILY_DETAIL_RECIPE`); style tunes only the
 * recipe's feature size (`microDetail.scale`, meters) and strength. The recipe graphs in
 * `backend/materials/detail/` scale their amplitudes by `strength` and read the frequency and seed
 * offset computed here.
 *
 * @module
 */

import type { DetailRecipeId } from "@toyart/style";

/** Generator Version per detail recipe (PROC-01 rules: bump when pixels change; QA-04 report lists them). */
export const DETAIL_RECIPE_VERSIONS: Readonly<Record<DetailRecipeId, number>> =
  /* @__PURE__ */ Object.freeze({
    none: 1,
    speckle: 1,
    bumps: 1,
    fuzz: 1,
    grain: 1,
    weave: 1,
    fiber: 1,
    glints: 1,
    brush: 1,
  });

/** What a recipe adds at `strength = 1` (principles.md §5 amplitudes, §6.4 table). */
export interface DetailAmplitude {
  /** ± OKLab lightness of the albedo variation. */
  readonly albedoL: number;
  /** Normal perturbation strength (full material class only; 0 = none). */
  readonly normal: number;
  /** Emissive range of the twinkling cells (`glints` only; [0, 0] otherwise). */
  readonly emissive: readonly [number, number];
}

/** The amplitudes of every recipe at `strength = 1`. */
export const DETAIL_AMPLITUDES: Readonly<Record<DetailRecipeId, DetailAmplitude>> =
  /* @__PURE__ */ Object.freeze({
    none: { albedoL: 0, normal: 0, emissive: [0, 0] },
    speckle: { albedoL: 0.03, normal: 0, emissive: [0, 0] },
    bumps: { albedoL: 0, normal: 0.08, emissive: [0, 0] },
    fuzz: { albedoL: 0.04, normal: 0.15, emissive: [0, 0] },
    grain: { albedoL: 0.05, normal: 0.04, emissive: [0, 0] },
    weave: { albedoL: 0.03, normal: 0.12, emissive: [0, 0] },
    fiber: { albedoL: 0.02, normal: 0, emissive: [0, 0] },
    glints: { albedoL: 0, normal: 0, emissive: [0.5, 1.5] },
    brush: { albedoL: 0.04, normal: 0.05, emissive: [0, 0] },
  });

/** Extra lightness of a Paper Cutout's edge band (`fiber` recipe, `edgeBand` attribute). */
export const FIBER_EDGE_BAND_LIGHTNESS = 0.04;
/** Glaze pooling darkens the bottom third by this much at `glazePooling = 1` (speckle). */
export const GLAZE_POOLING_LIGHTNESS = 0.05;
/** Low-frequency felt variation (diorama.md felt recipe step 1): world-space period, meters. */
export const FELT_VARIATION_SCALE_M = 3;
/** Low-frequency felt variation amplitudes: ± OKLab L and ± hue degrees. */
export const FELT_VARIATION = /* @__PURE__ */ Object.freeze({ lightness: 0.04, hueDeg: 6 });

/** Smallest feature size the recipes accept, meters (keeps the frequency finite). */
const MIN_SCALE_M = 1e-4;

/** Noise frequency (cycles per meter) for a feature size in meters. */
export function detailFrequency(scaleMeters: number): number {
  return 1 / Math.max(scaleMeters, MIN_SCALE_M);
}

/** A family's constant seed as a noise-space offset in [0, 256) (exact in float32 steps of 1/256). */
export function detailSeedOffset(seed: number): number {
  return ((seed >>> 0) % 65536) / 256;
}

/** The largest albedo lightness change of a recipe at a given strength (checklist item 8). */
export function detailAlbedoAmplitude(recipe: DetailRecipeId, strength: number): number {
  return DETAIL_AMPLITUDES[recipe].albedoL * Math.max(strength, 0);
}
