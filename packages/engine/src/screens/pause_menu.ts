/**
 * Default Screen `engine.menu.pause` (M16 contract §17.1): Resume, Settings, Multiplayer, Account,
 * Leave Room and Leave. It holds Ticks only offline (`installDefaultScreens` registers the matching
 * definition). The items are chosen when the Screen opens:
 *
 * - Multiplayer and Account only when those Screens are installed;
 * - Leave Room only while in a Room (`game.room.leave()`; a failure shows a toast);
 * - Leave only for a Menu Owner other than slot 0 who is still joined (M20 §5): the Screen closes
 *   and that Local Player leaves (`localPlayers.leave(owner)`).
 *
 * Since M22 (§13.2) the items carry icons and the Screen is `toy-pause`: the Level behind it is
 * dimmed, and blurred at `medium` Quality and above only (the Screens CSS reads
 * `data-toy-quality` on the Overlay root).
 *
 * @module
 */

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
  screensContextOf,
  screenTitle,
} from "./screen_context.ts";

/** The pause menu: Resume, Settings, Multiplayer, Account and Leave. */
export const PAUSE_SCREEN: ScreenDefinition = defineScreen({
  name: "engine.menu.pause",
  doc: "The pause menu: Resume, Settings, Multiplayer, Account and Leave.",
  holdTicks: true,
  labelKey: "engine.menu.pause",
  mount(host) {
    const context = screensContextOf(host.world);
    const { room, localPlayers } = context.host;
    const ui = host.ui;
    const owner = host.player;
    const items: MenuListItem[] = [
      { id: "resume", labelKey: "engine.menu.resume", icon: "play" },
      { id: "settings", labelKey: "engine.menu.settings", icon: "settings" },
    ];
    if (context.screens["engine.menu.rooms"] !== undefined) {
      items.push({ id: "multiplayer", labelKey: "engine.menu.multiplayer", icon: "users" });
    }
    if (context.screens["engine.menu.account"] !== undefined) {
      items.push({ id: "account", labelKey: "engine.menu.account", icon: "user" });
    }
    if (room.info !== null) {
      items.push({ id: "leaveRoom", labelKey: "engine.menu.leaveRoom", icon: "door-open" });
    }
    if (owner !== 0 && localPlayers.player(owner) !== null) {
      items.push({ id: "leave", labelKey: "engine.menu.leave", icon: "door-open" });
    }
    const list = menuList(ui, {
      items,
      onPress(id) {
        switch (id) {
          case "resume":
            host.close();
            return;
          case "settings":
            openDefaultScreen(context, "engine.menu.settings", owner);
            return;
          case "multiplayer":
            openDefaultScreen(context, "engine.menu.rooms", owner);
            return;
          case "account":
            openDefaultScreen(context, "engine.menu.account", owner);
            return;
          case "leaveRoom":
            host.close();
            room.leave().catch(() => failureToast(ui, "engine.menu.failed"));
            return;
          case "leave":
            host.close();
            localPlayers.leave(owner);
            return;
        }
      },
    });
    ensureScreensCss(ui);
    host.element.classList.add("toy-pause");
    host.element.append(screenTitle(ui, "engine.menu.pause.title"), list.element);
    host.focusGroup(list.element);
    return { dispose: () => list.dispose() };
  },
});
