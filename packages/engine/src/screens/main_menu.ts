/**
 * Default Screen `engine.menu.main` (M16 contract §17.1): the main menu with the Game's title and
 * Play, Multiplayer (Room browser), Settings and Account. It holds Ticks offline and is not
 * dismissible (Escape and gamepad Start do nothing there). Play closes it and runs the Play action
 * (`installDefaultScreens({ mainMenu: { onPlay } })`; default: quick join when multiplayer is on and
 * a net client exists, else nothing); a failed Play shows a toast. Multiplayer and Account appear
 * only when those Screens are installed.
 *
 * @module
 */

import { defineScreen, menuList, type MenuListItem, type ScreenDefinition } from "@toyart/ui";
import {
  failureToast,
  openDefaultScreen,
  screensContextOf,
  screenTitle,
} from "./screen_context.ts";

/** The main menu: title, Play, Multiplayer, Settings and Account. */
export const MAIN_MENU_SCREEN: ScreenDefinition = defineScreen({
  name: "engine.menu.main",
  doc: "The main menu: title, Play, Multiplayer, Settings and Account.",
  holdTicks: true,
  dismissible: false,
  labelKey: "engine.menu.main",
  mount(host) {
    const context = screensContextOf(host.world);
    const ui = host.ui;
    const items: MenuListItem[] = [{ id: "play", labelKey: "engine.menu.play" }];
    if (context.screens["engine.menu.rooms"] !== undefined) {
      items.push({ id: "multiplayer", labelKey: "engine.menu.multiplayer" });
    }
    items.push({ id: "settings", labelKey: "engine.menu.settings" });
    if (context.screens["engine.menu.account"] !== undefined) {
      items.push({ id: "account", labelKey: "engine.menu.account" });
    }
    const list = menuList(ui, {
      items,
      onPress(id) {
        if (id === "play") {
          host.close();
          Promise.resolve()
            .then(() => context.mainMenu.onPlay())
            .catch(() => failureToast(ui, "engine.menu.failed"));
        } else if (id === "multiplayer") {
          openDefaultScreen(context, "engine.menu.rooms", host.player);
        } else if (id === "settings") {
          openDefaultScreen(context, "engine.menu.settings", host.player);
        } else if (id === "account") {
          openDefaultScreen(context, "engine.menu.account", host.player);
        }
      },
    });
    host.element.append(screenTitle(ui, context.mainMenu.titleKey), list.element);
    host.focusGroup(list.element);
    return { dispose: () => list.dispose() };
  },
});
