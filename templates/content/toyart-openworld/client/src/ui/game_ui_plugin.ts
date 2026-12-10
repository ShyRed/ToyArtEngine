/**
 * Plugin "gameUi": the HUD on the engine's Overlay. The page (`main.ts`) adds it, not the Project
 * Definition, because HUD elements need a document (headless tests that want the UI pass
 * `createGame({ ui: { document } })` with a fake one). The title, the pause menu and the settings
 * come from the engine's default Screens, which `connectOnline` (`../online.ts`) installs.
 *
 * The bell's "E Ring" prompt and the Build Mode palette strip come from the Gameplay Kit.
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { mountObjective } from "./objective.ts";
import { mountWoodCounter } from "./wood_counter.ts";

/** Plugin "gameUi": the wood counter and the spring objective. */
export const gameUiPlugin = definePlugin({
  name: "gameUi",
  doc: "The HUD: the wood counter and the objective until spring has come.",
  setup(world) {
    const ui = world.resource("ui");
    const removeCounter = mountWoodCounter(ui, world);
    const removeObjective = mountObjective(ui);
    return () => {
      removeObjective();
      removeCounter();
    };
  },
});
