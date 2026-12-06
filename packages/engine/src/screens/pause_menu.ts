/**
 * Default Screen `engine.menu.pause` (M16 contract §17.1): The pause menu: Resume, Settings, Multiplayer, Account and Leave.
 *
 * @module
 */

import { defineScreen, type ScreenDefinition } from "@toyart/ui";

/** The pause menu: Resume, Settings, Multiplayer, Account and Leave. */
export const PAUSE_SCREEN: ScreenDefinition = defineScreen({
  name: "engine.menu.pause",
  doc: "The pause menu: Resume, Settings, Multiplayer, Account and Leave.",
  mount() {
    throw new Error("not implemented: PAUSE_SCREEN");
  },
});
