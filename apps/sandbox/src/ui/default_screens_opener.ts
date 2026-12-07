/**
 * The engine's default settings and touch layout Screens in the sandbox (UI-04, A11Y-03; M18
 * contract §12.4, §13.3): the sandbox keeps its own pause Screen, so these two default Screens are
 * not reachable from a menu. Automation pages get `openDefaultScreen(name)` (main.ts) so the e2e
 * tests can check the longest rows of the default settings Screen at 200 % text.
 *
 * `@toyart/engine/screens` loads on the first call (its own chunk) and installs once, without the
 * main menu, the default pause Screen, the Room browser or the account Screen.
 *
 * @module
 */

import type { BrowserGame, HeadlessGame } from "@toyart/engine";
import type { DefaultScreens } from "@toyart/engine/screens";

/** The default Screens the sandbox can open. */
export type SandboxDefaultScreen = "engine.menu.settings" | "engine.menu.touchLayout";

/** Opens a default Screen over whatever is open; resolves once it is pushed. */
export type DefaultScreenOpener = (name: SandboxDefaultScreen) => Promise<void>;

/** Creates the opener of `game`'s default settings and touch layout Screens (installed lazily). */
export function createDefaultScreenOpener(game: BrowserGame | HeadlessGame): DefaultScreenOpener {
  let installed: Promise<DefaultScreens> | null = null;
  return async (name) => {
    installed ??= import("@toyart/engine/screens").then(({ installDefaultScreens }) =>
      installDefaultScreens(game, {
        mainMenu: false,
        pause: false,
        roomBrowser: false,
        account: false,
      })
    );
    (await installed).open(name);
  };
}
