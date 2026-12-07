/**
 * Plugin "game": the Game's own Components, Resources and Systems. The Project Definition
 * (`toyart.project.ts`) passes it to the Game next to the Gameplay Kit, so the page, headless tests
 * and the content tools all know the `bell` Component.
 *
 * Most of this Game is the kit's: wood is a `collectible`, the bell an `interactable`, building is
 * the kit's Build Mode and spring a World Transformation Event. This Plugin adds what ties them
 * together. Gameplay that must be fair across Players is decided by the server: declare a Game
 * Action in `../protocol/schema.ts`, run `deno task codegen` and write its Rule Handler in
 * `Server/Rules/`.
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { Bell, ringBells } from "./bell.ts";
import { BuildingResource, toggleBuildMode } from "./building.ts";
import { Online } from "./online.ts";

/** Plugin "game": the bell and the Build Mode toggle. */
export const gamePlugin = definePlugin({
  name: "game",
  doc:
    "The starter Game's gameplay: the bell that brings spring (RingBell in a Room) and B for Build Mode.",
  components: [Bell],
  resources: [Online, BuildingResource],
  systems: { ringBells, toggleBuildMode },
});
