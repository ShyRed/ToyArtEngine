/**
 * `@toyart/engine/screens`: the default Screens (M16 contract §17, UI-04, UI-15), an opt-in entry:
 * main menu, pause, settings (Graphics, Audio, Controls, Accessibility, Language), Room browser and
 * account Screens, installed with `installDefaultScreens(game, options)`. Any of them is replaceable
 * by a Game Screen of the same name.
 *
 * @module
 */

export type {
  DefaultScreenName,
  DefaultScreens,
  DefaultScreensOptions,
} from "./src/screens/default_screens.ts";
export { installDefaultScreens } from "./src/screens/default_screens.ts";
export { MAIN_MENU_SCREEN } from "./src/screens/main_menu.ts";
export { PAUSE_SCREEN } from "./src/screens/pause_menu.ts";
export { ROOM_BROWSER_SCREEN } from "./src/screens/room_browser.ts";
export { ACCOUNT_SCREEN } from "./src/screens/account_screen.ts";
export type { SettingsTab } from "./src/screens/settings/settings_screen.ts";
export { SETTINGS_SCREEN } from "./src/screens/settings/settings_screen.ts";
export { TOUCH_LAYOUT_SCREEN } from "./src/screens/touch_layout_screen.ts";
