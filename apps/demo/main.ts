/**
 * Demo game entry point: "Windup Playroom" (docs/demo-game.md), a wind-up toy adventure built on
 * the public `@toyart/engine` API only.
 *
 * M02 slice: the graybox Tabletop hub (top-down, dash lanes, ramps) and Shelf 1 (platformer: book
 * gaps, sloped spines, drawers, one-way edges). Collect gears; three open the portal to the shelf.
 *
 * Controls: WASD / arrows / left stick move, Space / South jumps (Shelf 1), Shift / R1 dashes
 * (Tabletop). F3 toggles the debug overlay and F4 the physics debug view in dev builds.
 *
 * @module
 */

import { createGame, isToyArtError } from "@toyart/engine";
import { demoPlugin } from "./src/demo_plugin.ts";
import { createGearCounterPlugin } from "./src/hud/gear_counter.ts";
import { tabletop } from "./src/levels/tabletop.ts";

const hud = document.querySelector<HTMLElement>("#gear-counter");

const game = createGame({
  container: "#game",
  perspective: "topDown",
  style: "diorama",
  plugins: hud === null ? [demoPlugin] : [demoPlugin, createGearCounterPlugin(hud)],
  level: tabletop,
});

try {
  await game.start();
} catch (error) {
  game.log.error(
    isToyArtError(error)
      ? error
      : `The demo failed to start: ${error instanceof Error ? error.message : String(error)}`,
  );
}
