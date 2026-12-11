/**
 * Default Screen `engine.menu.main` (M16 contract §17.1): the main menu with the Game's title and
 * Play, Multiplayer (Room browser), Settings and Account. It holds Ticks offline and is not
 * dismissible (Escape and gamepad Start do nothing there). Play closes it and runs the Play action
 * (`installDefaultScreens({ mainMenu: { onPlay } })`; default: quick join when multiplayer is on and
 * a net client exists, else nothing); a failed Play shows a toast. Multiplayer and Account appear
 * only when those Screens are installed.
 *
 * Since M22 (§13.2) it is the title Screen (`toy-title toy-title--<backdrop>`): the menu sits on a
 * plate over the left 40 % of the view, its items carry icons, and the start Level shows behind it
 * as the title backdrop (`title_backdrop.ts`: `live`, `still` or `none`; `still` holds the frame
 * rate only while the Room is offline, like the Tick hold).
 *
 * @module
 */

import type { ViewOverride } from "@toyart/render";
import {
  defineScreen,
  ensureScreensCss,
  menuList,
  type MenuListItem,
  type ScreenDefinition,
} from "@toyart/ui";
import {
  failureToast,
  openDefaultScreen,
  type ScreensContext,
  screensContextOf,
  screenTitle,
} from "./screen_context.ts";
import { resolveTitleBackdrop, startTitleBackdrop, type TitleBackdrop } from "./title_backdrop.ts";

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
    const items: MenuListItem[] = [{ id: "play", labelKey: "engine.menu.play", icon: "play" }];
    if (context.screens["engine.menu.rooms"] !== undefined) {
      items.push({ id: "multiplayer", labelKey: "engine.menu.multiplayer", icon: "users" });
    }
    items.push({ id: "settings", labelKey: "engine.menu.settings", icon: "settings" });
    if (context.screens["engine.menu.account"] !== undefined) {
      items.push({ id: "account", labelKey: "engine.menu.account", icon: "user" });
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
    const backdrop = titleBackdrop(context);
    ensureScreensCss(ui);
    host.element.classList.add("toy-title", `toy-title--${backdrop.mode}`);
    host.element.append(screenTitle(ui, context.mainMenu.titleKey), list.element);
    host.focusGroup(list.element);
    return {
      dispose() {
        backdrop.stop();
        list.dispose();
      },
    };
  },
});

/** Starts the title backdrop the context asks for (`none` without a renderer). */
function titleBackdrop(context: ScreensContext): TitleBackdrop {
  const { renderer, frameRate, ui, world, room } = context.host;
  const currentView = renderer?.currentView;
  const setViewOverride = renderer?.setViewOverride;
  const view = currentView !== undefined && setViewOverride !== undefined
    ? {
      currentView: () => currentView.call(renderer),
      setViewOverride: (next: ViewOverride | null) => setViewOverride.call(renderer, next),
      time: renderer?.time,
    }
    : undefined;
  const mode = resolveTitleBackdrop(
    context.mainMenu.backdrop,
    renderer?.quality,
    view !== undefined && frameRate !== undefined,
    ui.reduceMotion,
  );
  const time = world.resource("time");
  return startTitleBackdrop({
    schedule: ui.schedule,
    realDelta: () => time.realDelta,
    view,
    frameRate,
    reduceMotion: () => ui.reduceMotion,
    room, // online a still backdrop holds nothing, so the Room's Snapshots drain on Ticks
  }, mode);
}
