/**
 * Default Screen `engine.menu.main` (M16 contract §17.1): The main menu: title, Play, Multiplayer, Settings and Account.
 *
 * @module
 */

import { defineScreen, type ScreenDefinition } from "@toyart/ui";

/** The main menu: title, Play, Multiplayer, Settings and Account. */
export const MAIN_MENU_SCREEN: ScreenDefinition = defineScreen({
  name: "engine.menu.main",
  doc: "The main menu: title, Play, Multiplayer, Settings and Account.",
  mount() {
    throw new Error("not implemented: MAIN_MENU_SCREEN");
  },
});
