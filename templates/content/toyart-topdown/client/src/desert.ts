/**
 * The desert behind the gate: the flower room and the sand south of the maze take a hotter colour
 * grade than the village around it. The Level's Style Zone `desert-zone` names the Style Layer
 * {@link DESERT_LAYER}; walking into the zone (the Player carries `styleAnchor`) blends the layer in
 * over 3 m, walking out blends it away. The Game Plugin registers the layer (`game_plugin.ts`).
 *
 * A Style Layer is a partial Style Preset: here only the grade's temperature changes, so the
 * Level's Style Preset (`diorama`, Mood `warm-afternoon`) stays everywhere else.
 *
 * @module
 */

import type { StyleOverride, World } from "@toyart/engine";

/** The Style Layer id the Level's desert Style Zone names (`styleZone.style`). */
export const DESERT_LAYER = "garden.desert";

/** The desert grade: warmer than the village's warm afternoon (TUNED). */
export const DESERT_GRADE: StyleOverride = Object.freeze({
  post: { grade: { temperature: 0.19 } },
});

/** Registers {@link DESERT_LAYER} in the World's style registry (Plugin setup). */
export function registerDesertLayer(world: World): void {
  world.resource("style").registry.registerLayer(DESERT_LAYER, DESERT_GRADE);
}
