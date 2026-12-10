/**
 * The Game's menus: the engine's default Screens (`@toyart/engine/screens`). The title Screen shows
 * the Game's name (`game.title` in `content/strings/en.strings.json`) over the start Level, which
 * renders behind it with a slowly orbiting camera (backdrop `live`; `still` at `low` Quality).
 * Escape / gamepad Start opens the pause menu (Resume, Settings, Multiplayer, Account, Leave Room,
 * and Leave for a second Local Player who opened it), and both reach the settings Screen. To use a
 * pause Screen of your own, pass it as `replace: { "engine.menu.pause": yourScreen }` (named
 * "engine.menu.pause").
 *
 * Play closes the title: the Game joins its Room on its own (`multiplayer.mode: "auto"` in
 * `../../toyart.project.ts`), so there is nothing else to start. A page opened on another Level
 * (`?level=…`, the links the editor and the tools use) skips the title and plays at once.
 *
 * @module
 */

import type { BrowserGame, HeadlessGame } from "@toyart/engine";
import {
  type DefaultScreens,
  type DefaultScreensOptions,
  installDefaultScreens,
} from "@toyart/engine/screens";

/** The String Table key of the title (the Game's name). */
export const TITLE_KEY = "game.title";

/** True when the page opens the start Level (no `?level=` in `search`): only then the title shows. */
export function showsTitle(search: string): boolean {
  return !new URLSearchParams(search).has("level");
}

/** The options of the default Screens: the title over a live backdrop when `title` is true. */
export function gameScreensOptions(title: boolean): DefaultScreensOptions {
  return {
    mainMenu: title ? { titleKey: TITLE_KEY, backdrop: "live", onPlay: () => {} } : false,
  };
}

/**
 * Installs the default Screens on the page's Game; `search` is the page's query string (default
 * `location.search`). Returns null without a document (headless tests), where Screens cannot show.
 */
export function installGameScreens(
  game: BrowserGame | HeadlessGame,
  search: string = globalThis.location?.search ?? "",
): DefaultScreens | null {
  if (game.ui.document === null) return null;
  return installDefaultScreens(game, gameScreensOptions(showsTitle(search)));
}
