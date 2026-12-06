/**
 * Plugin "gameUi": the HUD and the pause Screen on the engine's Overlay. The page (`main.ts`) adds
 * it, not the Project Definition, because HUD elements need a document (headless tests that want
 * the UI pass `createGame({ ui: { document } })` with a fake one).
 *
 * The pause Screen is the engine's default one (`@toyart/engine/screens`): Resume, and Leave for a
 * second Local Player. `installDefaultScreens(game)` adds the settings, Room browser and account
 * Screens to it and a main menu; see docs/gameplay-kit.md in the ToyArtEngine repository.
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { PAUSE_SCREEN } from "@toyart/engine/screens";
import { mountItemCounters } from "./item_counters.ts";

/** Plugin "gameUi": the key and flower counters and the pause Screen on Escape / Start. */
export const gameUiPlugin = definePlugin({
  name: "gameUi",
  doc: "The HUD key and flower counters and the default pause Screen on Escape / gamepad Start.",
  setup(world) {
    const ui = world.resource("ui");
    const removeCounters = mountItemCounters(ui);
    const stopPause = ui.screens.openOn("pause", PAUSE_SCREEN);
    return () => {
      stopPause();
      removeCounters();
    };
  },
});
