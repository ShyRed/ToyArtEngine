/**
 * The default Screens (M16 contract §17.1, UI-04): main menu, pause, settings, Room browser,
 * account and touch layout (M18 §12.4) Screens, installed by `installDefaultScreens`; any of them
 * is replaceable by a Game Screen of the same name (`replace`) or by not installing it.
 *
 * Installing registers the Screens for the Game's World (so the menus open each other), opens the
 * pause Screen on the `pause` Action and shows the main menu once when enabled. The main menu and
 * the pause Screen hold Ticks only while the Game is offline (a Room cannot pause for one client):
 * the pause trigger is re-registered with the matching definition whenever the Room status changes
 * between offline and online.
 *
 * @module
 */

import type { LocalPlayerSlot } from "@toyart/input";
import { defineScreen, type ScreenDefinition, type ScreenHandle } from "@toyart/ui";
import type { BrowserGame, HeadlessGame } from "../game.ts";
import { kitErrors } from "../kit/kit_errors.ts";
import { addOptInStrings } from "../opt_in_strings.ts";
import { ACCOUNT_SCREEN } from "./account_screen.ts";
import { installLoadingTips } from "./loading_tips.ts";
import { MAIN_MENU_SCREEN } from "./main_menu.ts";
import { PAUSE_SCREEN } from "./pause_menu.ts";
import { ROOM_BROWSER_SCREEN } from "./room_browser.ts";
import {
  ALL_SETTINGS_TABS,
  defaultPlay,
  type DefaultScreensHost,
  hostOfGame,
  registerScreensContext,
  type ScreensContext,
  unregisterScreensContext,
} from "./screen_context.ts";
import { SETTINGS_SCREEN, type SettingsTab } from "./settings/settings_screen.ts";
import type { TitleBackdropMode } from "./title_backdrop.ts";
import { TOUCH_LAYOUT_SCREEN } from "./touch_layout_screen.ts";

/** The name of each default Screen. */
export type DefaultScreenName =
  | "engine.menu.main"
  | "engine.menu.pause"
  | "engine.menu.settings"
  | "engine.menu.rooms"
  | "engine.menu.account"
  | "engine.menu.touchLayout";

/** Options of {@link installDefaultScreens}. */
export interface DefaultScreensOptions {
  /** Show the main menu at start (default false); an object sets its title key and Play action. */
  readonly mainMenu?: boolean | {
    /** Default "game.title". */
    readonly titleKey?: string;
    /** Default: `game.room.quickJoin()` when multiplayer is on and a net client exists, else nothing. */
    readonly onPlay?: () => void | Promise<void>;
    /**
     * Since M22 (§13.2): the start Level behind the title. `live` (default) orbits the camera
     * slowly, `still` shows one settled Frame and holds the frame rate (what `live` becomes at
     * `low` Quality), `none` a plain backdrop (also every headless Game).
     */
    readonly backdrop?: TitleBackdropMode;
  };
  /** Default true: the pause Screen opens on the `pause` Action. */
  readonly pause?: boolean;
  /** Default true when a net client exists. */
  readonly roomBrowser?: boolean;
  /** Default true when a net client exists. */
  readonly account?: boolean;
  /** Default all five. */
  readonly settingsTabs?: readonly SettingsTab[];
  /**
   * Since M22 (§13.3): String Table keys of the tips the loading screen shows, one at a time
   * (default the engine's `engine.tip.1` to `engine.tip.5`; `[]` shows none).
   */
  readonly loadingTips?: readonly string[];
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

/** The default definition of each Screen. */
const DEFAULTS: Readonly<Record<DefaultScreenName, ScreenDefinition<void>>> = {
  "engine.menu.main": MAIN_MENU_SCREEN,
  "engine.menu.pause": PAUSE_SCREEN,
  "engine.menu.settings": SETTINGS_SCREEN,
  "engine.menu.rooms": ROOM_BROWSER_SCREEN,
  "engine.menu.account": ACCOUNT_SCREEN,
  "engine.menu.touchLayout": TOUCH_LAYOUT_SCREEN,
};

/** `screen` with `holdTicks` set to `hold` (the same object when it already matches). */
function withHold(screen: ScreenDefinition<void>, hold: boolean): ScreenDefinition<void> {
  return (screen.holdTicks === true) === hold
    ? screen
    : defineScreen({ ...screen, holdTicks: hold });
}

/** Installs the default Screens on a Game (browser, or headless with the UI test document). TAE9044. */
export function installDefaultScreens(
  game: BrowserGame | HeadlessGame,
  options: DefaultScreensOptions = {},
): DefaultScreens {
  const renderer = game.kind === "browser" ? game.renderer : undefined;
  const frameRate = game.kind === "browser" ? game.frameRate : undefined;
  return installDefaultScreensWith(
    hostOfGame({ ...pickGame(game), renderer, frameRate }),
    options,
  );
}

/** The members of a Game handle the host reads (getters read once, here). */
function pickGame(game: BrowserGame | HeadlessGame) {
  return {
    world: game.world,
    ui: game.ui,
    settings: game.settings,
    input: game.input,
    room: game.room,
    net: game.net,
    localPlayers: game.localPlayers,
  };
}

/**
 * {@link installDefaultScreens} over an explicit host (internal: tests pass a fake Room, net client
 * or timers).
 */
export function installDefaultScreensWith(
  host: DefaultScreensHost,
  options: DefaultScreensOptions = {},
): DefaultScreens {
  addOptInStrings(host.ui);
  const replace = options.replace ?? {};
  for (const [key, screen] of Object.entries(replace)) {
    if (screen !== undefined && screen.name !== key) {
      throw kitErrors.defaultScreenReplacedWrongly({ key, name: String(screen.name) });
    }
  }
  const online = host.net !== null;
  const wanted: Record<DefaultScreenName, boolean> = {
    "engine.menu.main": options.mainMenu !== undefined && options.mainMenu !== false,
    "engine.menu.pause": options.pause !== false,
    "engine.menu.settings": true,
    "engine.menu.rooms": options.roomBrowser ?? online,
    "engine.menu.account": options.account ?? online,
    "engine.menu.touchLayout": true,
  };
  const screens: Partial<Record<DefaultScreenName, ScreenDefinition<void>>> = {};
  for (const name of Object.keys(DEFAULTS) as DefaultScreenName[]) {
    if (wanted[name]) screens[name] = (replace[name] as ScreenDefinition<void>) ?? DEFAULTS[name];
  }
  const menu = typeof options.mainMenu === "object" ? options.mainMenu : {};
  const context: ScreensContext = {
    host,
    screens,
    settingsTabs: options.settingsTabs ?? ALL_SETTINGS_TABS,
    mainMenu: {
      titleKey: menu.titleKey ?? "game.title",
      onPlay: menu.onPlay ?? defaultPlay(host),
      backdrop: menu.backdrop,
    },
    opened: new Set(),
  };
  registerScreensContext(context);
  const removeLoadingTips = installLoadingTips(host.ui, options.loadingTips);

  const offline = () => host.room.status === "offline";
  // The main menu and pause hold Ticks only offline; a Game's replacement keeps its own setting.
  const holding = (name: DefaultScreenName, screen: ScreenDefinition<void>) =>
    screen === DEFAULTS[name] ? withHold(screen, offline()) : screen;

  // The default main menu stays open across a Room status change (a Room that falls back offline
  // after install, or a join), so it holds Ticks through a hold of its own that follows the
  // status instead of a holdTicks fixed when it was pushed.
  const mainMenus = new Set<ScreenHandle>();
  let releaseMainHold: (() => void) | null = null;
  const syncMainHold = () => {
    const hold = mainMenus.size > 0 && offline();
    if (hold && releaseMainHold === null) {
      releaseMainHold = host.world.resource("time").hold("ui.screen:engine.menu.main");
    } else if (!hold && releaseMainHold !== null) {
      releaseMainHold();
      releaseMainHold = null;
    }
  };

  // A pause Screen opened by its trigger (no handle comes back from openOn) registers itself in
  // `context.opened` while mounted, so a Room join and dispose() close it like any other.
  const tracked = (screen: ScreenDefinition<void>): ScreenDefinition<void> =>
    defineScreen({
      ...screen,
      mount(screenHost) {
        let close!: () => void;
        const closed = new Promise<undefined>((resolve) => close = () => resolve(undefined));
        const handle: ScreenHandle = {
          name: screen.name,
          get player() {
            return screenHost.player;
          },
          closed,
          close: (result?: unknown) => screenHost.close(result),
        };
        context.opened.add(handle);
        const view = screen.mount(screenHost) ?? {};
        return {
          ...(view.onBack === undefined ? {} : { onBack: () => view.onBack!() }),
          ...(view.onResume === undefined ? {} : { onResume: () => view.onResume!() }),
          dispose() {
            context.opened.delete(handle);
            close();
            view.dispose?.();
          },
        };
      },
    });

  let stopPause: (() => void) | null = null;
  let pausedOffline: boolean | null = null;
  const armPause = () => {
    const pause = screens["engine.menu.pause"];
    if (pause === undefined || pausedOffline === offline()) return;
    pausedOffline = offline();
    stopPause?.();
    stopPause = host.ui.screens.openOn("pause", tracked(holding("engine.menu.pause", pause)));
  };
  armPause();
  const stopRoomWatch = host.room.onChange(() => {
    armPause();
    syncMainHold();
  });

  const open = (name: DefaultScreenName, player: LocalPlayerSlot = 0): ScreenHandle => {
    const screen = screens[name];
    if (screen === undefined) throw new Error(`default Screen "${name}" is not installed`);
    const mainMenu = name === "engine.menu.main" && screen === DEFAULTS[name];
    const definition = mainMenu ? withHold(screen, false) : holding(name, screen);
    const handle = host.ui.screens.push(definition, undefined, { player });
    context.opened.add(handle);
    if (mainMenu) mainMenus.add(handle);
    syncMainHold();
    void handle.closed.then(() => {
      context.opened.delete(handle);
      if (mainMenus.delete(handle)) syncMainHold();
    });
    return handle;
  };
  if (wanted["engine.menu.main"]) open("engine.menu.main");

  return {
    names: Object.keys(screens) as DefaultScreenName[],
    open: (name, openOptions) => open(name, openOptions?.player ?? 0),
    dispose() {
      stopPause?.();
      stopPause = null;
      stopRoomWatch();
      for (const handle of [...context.opened]) handle.close();
      mainMenus.clear();
      syncMainHold();
      unregisterScreensContext(context);
      removeLoadingTips();
    },
  };
}
