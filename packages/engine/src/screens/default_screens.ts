/**
 * The default Screens (M16 contract §17.1, UI-04): main menu, pause, settings, Room browser and
 * account Screens, installed by `installDefaultScreens`; any of them is replaceable by a Game Screen
 * of the same name (`replace`) or by not installing it.
 *
 * @module
 */

import type { LocalPlayerSlot } from "@toyart/input";
import type { ScreenDefinition, ScreenHandle } from "@toyart/ui";
import type { BrowserGame, HeadlessGame } from "../game.ts";
import type { SettingsTab } from "./settings/settings_screen.ts";

/** The name of each default Screen. */
export type DefaultScreenName =
  | "engine.menu.main"
  | "engine.menu.pause"
  | "engine.menu.settings"
  | "engine.menu.rooms"
  | "engine.menu.account";

/** Options of {@link installDefaultScreens}. */
export interface DefaultScreensOptions {
  /** Show the main menu at start (default false); an object sets its title key and Play action. */
  readonly mainMenu?: boolean | {
    /** Default "game.title". */
    readonly titleKey?: string;
    /** Default: `game.room.quickJoin()` when multiplayer is on and a net client exists, else nothing. */
    readonly onPlay?: () => void | Promise<void>;
  };
  /** Default true: the pause Screen opens on the `pause` Action. */
  readonly pause?: boolean;
  /** Default true when a net client exists. */
  readonly roomBrowser?: boolean;
  /** Default true when a net client exists. */
  readonly account?: boolean;
  /** Default all five. */
  readonly settingsTabs?: readonly SettingsTab[];
  /** Game Screens that replace default ones; each must carry the key as its name (TAE9044). */
  // deno-lint-ignore no-explicit-any
  readonly replace?: Partial<Record<DefaultScreenName, ScreenDefinition<any>>>;
}

/** The installed default Screens. */
export interface DefaultScreens {
  /** The installed Screens' names. */
  readonly names: readonly DefaultScreenName[];
  /** Opens a default Screen (for a Local Player as Menu Owner; default slot 0). */
  open(name: DefaultScreenName, options?: { readonly player?: LocalPlayerSlot }): ScreenHandle;
  /** Closes the default Screens and removes their bindings (the pause Action). */
  dispose(): void;
}

/** Installs the default Screens on a Game (browser, or headless with the UI test document). TAE9044. */
export function installDefaultScreens(
  _game: BrowserGame | HeadlessGame,
  _options?: DefaultScreensOptions,
): DefaultScreens {
  throw new Error("not implemented: installDefaultScreens");
}
