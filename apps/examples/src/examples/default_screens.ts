/**
 * Example "default-screens" (UI-04, UI-15): one call, `installDefaultScreens(game, options)` from
 * `@toyart/engine/screens`, adds the engine's main menu (shown at start, titled by the Game's
 * `game.title` String Table key), the pause menu on the `pause` Action (Escape, gamepad Start), and
 * the settings Screen with its Graphics, Audio, Controls, Accessibility and Language tabs. With a
 * Game server the Room browser and the account Screen join them.
 *
 * Every setting applies within the Frame it changes and persists through `game.settings`. A Game
 * replaces any default Screen by passing its own definition of the same name in `replace`, or
 * leaves one out (`pause: false`).
 *
 * @module
 */

import { defineLevel, type Game } from "@toyart/engine";
import { installDefaultScreens } from "@toyart/engine/screens";
import { defineExample } from "../define_example.ts";
import { block, ground, spawnPlayer } from "../example_scene.ts";

/** Installs the default Screens with the main menu. */
function installScreens(game: Game): void {
  installDefaultScreens(game, {
    mainMenu: { titleKey: "game.title" },
    // Offline here, so no Room browser or account Screen (they need a Game server).
    roomBrowser: false,
    account: false,
  });
}

/** The example: a small yard behind the engine's main menu. */
export const defaultScreensExample = defineExample({
  name: "default-screens",
  titleKey: "examples.default-screens",
  doc: "Press Play, then Escape for the pause menu; open Settings from either.",
  plugins: [],
  setup: installScreens,
  level: defineLevel({
    name: "defaultScreens",
    perspective: "topDown",
    entities: [
      ground(14, 10),
      block("crate", { x: 2, y: 0.5, z: -1 }, { x: 1, y: 1, z: 1 }, "wood"),
    ],
    setup(world) {
      spawnPlayer(world, { position: { x: 0, y: 0.5, z: 2 } });
    },
  }),
});
