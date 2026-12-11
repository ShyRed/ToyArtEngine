/**
 * Plugin "gameUi": the HUD on the engine's Overlay. The page (`main.ts`) adds it, not the Project
 * Definition, because HUD elements need a document (headless tests that want the UI pass
 * `createGame({ ui: { document } })` with a fake one).
 *
 * The menus (title, pause on Escape / Start, settings) are the engine's default Screens, which
 * `connectOnline` (`../online.ts`) installs through `game_screens.ts`; see docs/gameplay-kit.md in
 * the ToyArtEngine repository.
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { mountItemCounters } from "./item_counters.ts";

/** Plugin "gameUi": the key and flower counters. */
export const gameUiPlugin = definePlugin({
  name: "gameUi",
  doc: "The HUD key and flower counters (HUD kit v2 plates with icons).",
  setup(world) {
    return mountItemCounters(world.resource("ui"));
  },
});
