/**
 * Default Screen `engine.menu.rooms` (M16 contract §17.1): the Room browser. It lists the open
 * public Rooms (`game.room.list()`, refreshed every {@link ROOM_BROWSER_REFRESH_MS} while open and on
 * Refresh), one row per Room with its Level, players of max players and a Join button; joins by Join
 * Code; creates a public or private Room; and quick-joins. A successful join closes every default
 * Screen opened through the menus. Failures show a localized toast (a failing refresh once per
 * failure streak).
 *
 * Focus groups, in navigation order: the Room rows with the Join Code row below them (one group, so
 * the Screen never has an empty group while no Room is open), then the action buttons.
 *
 * @module
 */

import type { RoomInfo } from "@toyart/net";
import { defineScreen, type ScreenDefinition } from "@toyart/ui";
import {
  closeDefaultScreens,
  failureToast,
  inputText,
  labelledInput,
  screenButton,
  screenElement,
  screensContextOf,
  type ScreenTimers,
  screenTitle,
} from "./screen_context.ts";

/** The Room list refreshes this often while the Room browser is open (TUNED). */
export const ROOM_BROWSER_REFRESH_MS = 5000;

/** The Room browser: open Rooms, join by Join Code, create and quick join. */
export const ROOM_BROWSER_SCREEN: ScreenDefinition = defineScreen({
  name: "engine.menu.rooms",
  doc: "The Room browser: open Rooms, join by Join Code, create and quick join.",
  labelKey: "engine.menu.rooms",
  mount(host) {
    const context = screensContextOf(host.world);
    const room = context.host.room;
    const timers: ScreenTimers = context.host.timers ?? (globalThis as unknown as ScreenTimers);
    const ui = host.ui;
    let open = true;

    const rows = screenElement(ui, "ul", "toy-list toy-room-list");
    rows.setAttribute("role", "list");
    const empty = screenElement(ui, "p", "toy-text");
    empty.setAttribute("data-toy-text", "engine.menu.rooms.empty");
    empty.setAttribute("hidden", ""); // until the first list answer

    const joined = () => {
      if (!open) return;
      host.close();
      closeDefaultScreens(context);
    };
    const attempt = (request: () => Promise<unknown>) => {
      request().then(joined, () => {
        if (open) failureToast(ui, "engine.menu.failed");
      });
    };

    const renderRooms = (rooms: readonly RoomInfo[]) => {
      const items = rooms.map((info, index) => {
        const item = screenElement(ui, "li", "toy-room");
        const text = screenElement(ui, "span", "toy-text");
        text.id = `${rows.id}-${index}`;
        text.textContent = `${info.level} · ${
          ui.localization.t("engine.menu.rooms.players", {
            players: info.players,
            max: info.maxPlayers,
          })
        }`;
        const join = screenButton(
          ui,
          "engine.menu.rooms.join",
          () => attempt(() => room.join({ roomId: info.roomId })),
        );
        join.setAttribute("data-toy-room", info.roomId);
        join.setAttribute("aria-describedby", text.id);
        item.append(text, join);
        return item;
      });
      rows.replaceChildren(...items);
      empty.toggleAttribute("hidden", rooms.length > 0);
    };

    let request = 0;
    let failing = false;
    const refresh = () => {
      const mine = ++request;
      room.list().then((rooms) => {
        if (!open || mine !== request) return;
        failing = false;
        renderRooms(rooms);
      }, () => {
        if (!open || mine !== request || failing) return;
        failing = true;
        failureToast(ui, "engine.menu.failed");
      });
    };

    rows.id = `${host.element.id || "toy-rooms"}-rows`;
    const code = labelledInput(ui, "engine.menu.rooms.joinCode", "text", "off");
    const codeRow = screenElement(ui, "div", "toy-row");
    codeRow.append(
      code.label,
      screenButton(ui, "engine.menu.rooms.joinByCode", () => {
        const joinCode = inputText(code.input).trim().toUpperCase();
        if (joinCode !== "") attempt(() => room.join({ joinCode }));
      }),
    );
    const actions = screenElement(ui, "div", "toy-row");
    actions.append(
      screenButton(ui, "engine.menu.rooms.quickJoin", () => attempt(() => room.quickJoin())),
      screenButton(ui, "engine.menu.rooms.create", () => attempt(() => room.create())),
      screenButton(
        ui,
        "engine.menu.rooms.createPrivate",
        () => attempt(() => room.create({ isPrivate: true })),
      ),
      screenButton(ui, "engine.menu.rooms.refresh", refresh),
    );
    const listing = screenElement(ui, "div", "toy-room-browser__rooms");
    listing.append(empty, rows, codeRow);
    host.element.append(screenTitle(ui, "engine.menu.rooms.title"), listing, actions);
    host.focusGroup(listing);
    host.focusGroup(actions, { orientation: "horizontal" });

    refresh();
    const timer = timers.setInterval(refresh, ROOM_BROWSER_REFRESH_MS);
    return {
      dispose() {
        open = false;
        timers.clearInterval(timer);
      },
    };
  },
});
