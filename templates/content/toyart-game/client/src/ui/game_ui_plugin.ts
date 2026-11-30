/**
 * Plugin "gameUi": the HUD and the pause Screen on the engine's Overlay. The page (`main.ts`) adds
 * it, not the Project Definition, because HUD elements need a document (headless tests that want
 * the UI pass `createGame({ ui: { document } })` with a fake one).
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { mountMarbleCounter } from "./marble_counter.ts";
import { pauseScreen } from "./pause_screen.ts";

/** Plugin "gameUi": the marble counter and the pause Screen on Escape / Start. */
export const gameUiPlugin = definePlugin({
  name: "gameUi",
  doc: "The HUD marble counter and the pause Screen on Escape / gamepad Start.",
  setup(world) {
    const ui = world.resource("ui");
    const removeCounter = mountMarbleCounter(ui);
    const stopPause = ui.screens.openOn("pause", pauseScreen);
    return () => {
      stopPause();
      removeCounter();
    };
  },
});
