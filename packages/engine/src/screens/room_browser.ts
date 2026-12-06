/**
 * Default Screen `engine.menu.rooms` (M16 contract §17.1): The Room browser: open Rooms, join by Join Code, create and quick join.
 *
 * @module
 */

import { defineScreen, type ScreenDefinition } from "@toyart/ui";

/** The Room browser: open Rooms, join by Join Code, create and quick join. */
export const ROOM_BROWSER_SCREEN: ScreenDefinition = defineScreen({
  name: "engine.menu.rooms",
  doc: "The Room browser: open Rooms, join by Join Code, create and quick join.",
  mount() {
    throw new Error("not implemented: ROOM_BROWSER_SCREEN");
  },
});
