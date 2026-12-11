/**
 * The demo's Level Scripts (M04 §6.4, §14.7): code a Level document runs after its Entities spawn,
 * named by the document's `script` (`content/levels/tabletop.level.json` says `"script":
 * "tabletop"`). Everything else about a Level (its pieces, Perspective, style, Player and camera)
 * is data in `content/levels/`.
 *
 * Every Level needs only one rule from code: a gear (or the wind-up key) collected once never comes
 * back, even after the Player leaves the Level and returns.
 *
 * @module
 */

import type { LevelScript } from "@toyart/engine";
import { removeCollectedGears } from "../progress.ts";

/** Level Scripts by name, registered through the demo Project Definition. */
export const demoLevelScripts: Readonly<Record<string, LevelScript>> = {
  tabletop: removeCollectedGears,
  shelfOne: removeCollectedGears,
  windowsill: removeCollectedGears,
};
