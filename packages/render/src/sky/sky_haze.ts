/**
 * Haze in the sky (REN-34; M21 contract §6.1): `fog.skyAmount` mixes the fog colour into the sky
 * toward the horizon, so height and distance haze reach the sky instead of ending at the last
 * object. The sky node (`backend/sky_node.ts`) and the environment probe (`sh_probe.ts`) both use
 * this weight; this file is its CPU reference.
 *
 * ```text
 * horizonFactor = 1 − smoothstep(0, SKY_HAZE_BAND, |dirY|)
 * sky           = mix(sky, fogColor, skyAmount · horizonFactor)
 * ```
 *
 * @module
 */

import { smoothstep } from "../post/style_vector_reads.ts";

/** How far above (and below) the horizon the haze reaches, as the direction's y (TUNED). */
export const SKY_HAZE_BAND = 0.5;

/** The fog weight in the sky for a view direction's y (0 = none, `skyAmount` at the horizon). */
export function skyHazeWeight(dirY: number, skyAmount: number): number {
  const amount = skyAmount <= 0 ? 0 : skyAmount >= 1 ? 1 : skyAmount;
  return amount * (1 - smoothstep(0, SKY_HAZE_BAND, Math.abs(dirY)));
}

/**
 * The fog weight of the screen-space sky (Storybook) at screen y (0 = top): the horizon share of
 * the screen gradient, so the haze sits where the gradient reaches the horizon colour.
 */
export function screenSkyHazeWeight(screenY: number, skyAmount: number): number {
  const amount = skyAmount <= 0 ? 0 : skyAmount >= 1 ? 1 : skyAmount;
  return amount * (1 - smoothstep(0.15, 0.95, 1 - screenY));
}
