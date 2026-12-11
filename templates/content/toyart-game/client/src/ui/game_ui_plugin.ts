/**
 * Plugin "gameUi": the HUD on the engine's Overlay. The page (`main.ts`) adds it, not the Project
 * Definition, because HUD elements need a document (headless tests that want the UI pass
 * `createGame({ ui: { document } })` with a fake one).
 *
 * The menus (title, pause on Escape / Start, settings) are the engine's default Screens, which
 * `connectOnline` (`../online.ts`) installs through `game_screens.ts`.
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { mountMarbleCounter } from "./marble_counter.ts";

/** Plugin "gameUi": the marble counter. */
export const gameUiPlugin = definePlugin({
  name: "gameUi",
  doc: "The HUD marble counter (a HUD kit v2 plate with an icon).",
  setup(world) {
    return mountMarbleCounter(world.resource("ui"));
  },
});
