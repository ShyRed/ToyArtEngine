/**
 * Plugin "gameUi": the HUD on the engine's Overlay. The page (`main.ts`) adds it, not the Project
 * Definition, because HUD elements need a document (headless tests that want the UI pass
 * `createGame({ ui: { document } })` with a fake one). The pause menu and the settings come from
 * the engine's default Screens, which `connectOnline` (`../online.ts`) installs.
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { mountHud } from "./hud.ts";

/** Plugin "gameUi": hearts and the coin counter. */
export const gameUiPlugin = definePlugin({
  name: "gameUi",
  doc: "The HUD: Player 1's hearts and the coin counter.",
  setup(world) {
    return mountHud(world.resource("ui"));
  },
});
