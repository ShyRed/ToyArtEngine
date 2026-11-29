/**
 * Demo game entry point: "Windup Playroom" (docs/demo-game.md), a wind-up toy adventure built on
 * the public `@toyart/engine` API only.
 *
 * M02 slice: the Tabletop hub (top-down, dash lanes, ramps) and Shelf 1 (platformer: book gaps,
 * sloped spines, drawers, one-way edges). Collect gears; three open the portal to the shelf.
 *
 * M03 slice: the Tabletop has the Diorama look and the shelf the Storybook look (each Level sets its
 * style), toy materials, outlines and blob shadows, squash and pickup bursts, a parallax paper
 * backdrop on Shelf 1, and a Quality Preset menu in the HUD (or `?quality=low|medium|high|auto`;
 * default `auto`: low on a coarse pointer, else high, with an automatic step-down).
 *
 * M04 slice: both Levels and every piece in them are JSON documents in `content/` (Level and Prefab
 * files referenced by Asset ID), the Player is the skinned, animated wind-up toy, and wind-up mice
 * patrol both Levels. The Project Definition (`toyart.project.ts`) brings the Plugin, the Level
 * Scripts and the first Level (`level.tabletop`); in dev, saving a file in `content/` updates the
 * running Game without a reload.
 *
 * Controls: WASD / arrows / left stick move, Space / South jumps (Shelf 1), Shift / R1 dashes
 * (Tabletop). F3 toggles the debug overlay and F4 the physics debug view in dev builds.
 *
 * @module
 */

import { createGame, isToyArtError, type Plugin } from "@toyart/engine";
import { demoProject } from "./toyart.project.ts";
import { createGearCounterPlugin } from "./src/hud/gear_counter.ts";
import { createQualityMenu, type QualitySelect } from "./src/hud/quality_menu.ts";

// HUD Plugins exist only on the page (they write HTML), so they are added here, not in the project.
const plugins: Plugin[] = [];
const gearCounter = document.querySelector<HTMLElement>("#gear-counter");
if (gearCounter !== null) plugins.push(createGearCounterPlugin(gearCounter));
const qualitySelect: QualitySelect | null = document.querySelector<HTMLSelectElement>(
  "#quality-menu",
);
const qualityMenu = qualitySelect === null ? null : createQualityMenu(qualitySelect);
if (qualityMenu !== null) plugins.push(qualityMenu.plugin);

const game = createGame({
  container: "#game",
  project: demoProject, // Plugin "demo", Level Scripts, content folder, first Level
  perspective: "topDown",
  style: "diorama", // the first Level sets its own style too
  plugins,
});
qualityMenu?.connect(game.renderer);

try {
  await game.start();
} catch (error) {
  game.log.error(
    isToyArtError(error)
      ? error
      : `The demo failed to start: ${error instanceof Error ? error.message : String(error)}`,
  );
}
