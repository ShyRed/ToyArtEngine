/**
 * Surfaces (AUD-12, M14 contract §12): the sound family of a body for impacts, the SFX Preset
 * and render variation each one plays, the Surface of each Material Family for `surface: "auto"`,
 * and the softness order that decides which of two dynamic bodies sounds.
 *
 * @module
 */

import type { SfxVariation } from "@toyart/procgen";

/** Every Surface. */
export const SURFACES = [
  "felt",
  "wood",
  "plastic",
  "ceramic",
  "paper",
  "gelWater",
  "metal",
] as const;
/** The sound family of a body for impacts. */
export type Surface = typeof SURFACES[number];

/** What a Surface plays. */
export interface SurfaceSound {
  /** Sound Reference. */
  readonly sound: string;
  /** Render variation (part of the SFX cache key), or undefined. */
  readonly variation: SfxVariation | undefined;
}

/** The sound of each Surface (§12). */
export const SURFACE_SOUNDS: Readonly<Record<Surface, SurfaceSound>> = {
  felt: { sound: "sfx.feltThump", variation: undefined },
  wood: { sound: "sfx.woodClack", variation: undefined },
  plastic: { sound: "sfx.plasticClick", variation: undefined },
  ceramic: { sound: "sfx.woodClack", variation: { pitchScale: 1.8, decayScale: 1.5 } },
  paper: { sound: "sfx.paperRustle", variation: undefined },
  gelWater: { sound: "sfx.splash", variation: { gainDb: -8 } },
  metal: { sound: "sfx.bonk", variation: { pitchScale: 1.3 } },
};

/** The Surface of each Material Family (`mesh.family`) for `surface: "auto"`. */
export const FAMILY_SURFACES: Readonly<Record<string, Surface>> = {
  felt: "felt",
  fabric: "felt",
  wood: "wood",
  vinyl: "plastic",
  glossyPlastic: "plastic",
  clay: "plastic",
  collectible: "plastic",
  emissive: "plastic",
  ceramic: "ceramic",
  glassMarble: "ceramic",
  paper: "paper",
  gelWater: "gelWater",
  paintedMetal: "metal",
};

/** Softness rank of each Surface (lower = softer): felt < paper < gelWater < plastic < ... */
export const SURFACE_SOFTNESS: Readonly<Record<Surface, number>> = {
  felt: 0,
  paper: 1,
  gelWater: 2,
  plastic: 3,
  wood: 4,
  ceramic: 5,
  metal: 6,
};

/** True for a Surface name. */
export function isSurface(value: string): value is Surface {
  return Object.hasOwn(SURFACE_SOFTNESS, value);
}
