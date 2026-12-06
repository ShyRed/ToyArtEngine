/**
 * Plugin "gameUi": the HUD and the pause Screen on the engine's Overlay. The page (`main.ts`) adds
 * it, not the Project Definition, because HUD elements need a document (headless tests that want
 * the UI pass `createGame({ ui: { document } })` with a fake one).
 *
 * The bell's "E Ring" prompt and the Build Mode palette strip come from the Gameplay Kit.
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { pauseScreen } from "./pause_screen.ts";
import { mountWoodCounter } from "./wood_counter.ts";

/** Plugin "gameUi": the wood counter and the pause Screen on Escape / Start. */
export const gameUiPlugin = definePlugin({
  name: "gameUi",
  doc: "The HUD wood counter and the pause Screen on Escape / gamepad Start.",
  setup(world) {
    const ui = world.resource("ui");
    const removeCounter = mountWoodCounter(ui, world);
    const stopPause = ui.screens.openOn("pause", pauseScreen);
    return () => {
      stopPause();
      removeCounter();
    };
  },
});
