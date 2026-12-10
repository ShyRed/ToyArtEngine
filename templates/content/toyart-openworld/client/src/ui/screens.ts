/**
 * Which of the engine's default Screens (`@toyart/engine/screens`) the Game installs: the title
 * Screen over the glade (a live backdrop: the camera slowly circles the camp behind the menu), the
 * pause menu with settings (Escape / gamepad Start; Leave for a second Local Player), and loading
 * tips of the Game's own between the engine's.
 *
 * `connectOnline` (`../online.ts`) passes these options to `installDefaultScreens`. A headless Game
 * (tests, `createTestWorld`) gets no title, so it starts playing at once.
 *
 * @module
 */

import type { Game } from "@toyart/engine";
import type { DefaultScreensOptions } from "@toyart/engine/screens";

/** The Game's loading tips (String Table keys), shown one at a time while the glade loads. */
export const LOADING_TIPS: readonly string[] = [
  "tip.bell",
  "tip.build",
  "tip.wood",
  "engine.tip.1",
  "engine.tip.2",
];

/** The default Screens options for a Game of this `kind`. */
export function screensOptions(kind: Game["kind"]): DefaultScreensOptions {
  return {
    // Play only closes the title: the Game joins the glade's Room by itself (`multiplayer.join:
    // "quick"` in toyart.project.ts), so the default Play (another quick join) is not wanted.
    mainMenu: kind === "browser"
      ? { titleKey: "game.title", backdrop: "live", onPlay: () => {} }
      : false,
    loadingTips: LOADING_TIPS,
  };
}
