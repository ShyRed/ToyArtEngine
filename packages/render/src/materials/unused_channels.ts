/**
 * Render-facing Style Vector channels deliberately unused in M03 (M03 contract §6.6), plus the
 * Style v3 channels of M21 that the Seed declares before their streams bind them (environment
 * light, sky haze, Material Family bakes and wear; `shafts` is not a render-facing section).
 *
 * @module
 */

import { MATERIAL_FAMILIES } from "@toyart/style";

/** Style v3 channels (M21 §4, §10, §11) not bound yet. */
const M21_UNBOUND_CHANNELS: readonly string[] = [
  "fog.skyAmount",
  "lighting.environment.intensity",
  "lighting.environment.reflection",
  ...MATERIAL_FAMILIES.flatMap((family) => [
    `materials.${family}.bake.strength`,
    `materials.${family}.bake.normalStrength`,
    `materials.${family}.bake.tileM`,
    `materials.${family}.wear`,
  ]),
];

/** Render-facing channels deliberately unused in M03 (e.g. materials.*.transmission). */
export const STYLE_CHANNELS_UNUSED_IN_M03: readonly string[] = [
  "palette.sky",
  "palette.bounce",
  "lighting.key.space=world",
  "shading.mode=soft",
  "materials.vinyl.transmission",
  "materials.glossyPlastic.transmission",
  "materials.clay.transmission",
  "materials.felt.transmission",
  "materials.wood.transmission",
  "materials.ceramic.transmission",
  "materials.fabric.transmission",
  "materials.paper.transmission",
  "materials.gelWater.transmission",
  "materials.collectible.transmission",
  "materials.emissive.transmission",
  "materials.paintedMetal.transmission",
  "materials.glassMarble.transmission",
  "post.dof.mode=off",
  "post.dof.tiltShift.focus=screen",
  ...M21_UNBOUND_CHANNELS,
];
