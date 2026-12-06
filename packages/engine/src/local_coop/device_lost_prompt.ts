/**
 * The lost-device policy (M20 contract §4.4; lazy). A Local Player whose gamepad disappeared is
 * `deviceLost`; its Input is already neutral, so its Character gets neutral intent. On top:
 *
 * - `"pausePlayer"` (default): the reconnect prompt (`coop.reconnect`, "Player {n}: reconnect a
 *   gamepad and press a button") in that Player's HUD panel, in its colour, removed on restore
 *   (the HUD part draws it; this module says which slots need it).
 * - `"pauseGame"`: `time.hold("coop.deviceLost")` and the modal Screen `coop.reconnect` with the
 *   same text and a Leave button (`localPlayers.leave(slot)`), both released on restore or leave.
 *
 * Applied in the Frame (`engine.localCoopUi`), after the Player list changed.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { LocalPlayerSlot } from "@toyart/input";
import { defineScreen, type ScreenHandle, type ScreenHost, type UiElement } from "@toyart/ui";
import type { DeviceLostPolicy } from "./local_players_options.ts";

/** The Tick Hold reason of the `pauseGame` policy. */
export const DEVICE_LOST_HOLD = "coop.deviceLost";

/** Props of the `coop.reconnect` Screen. */
interface ReconnectProps {
  readonly slot: LocalPlayerSlot;
  readonly leave: () => void;
}

/** The modal Screen of the `pauseGame` policy. */
const reconnectScreen = defineScreen<ReconnectProps>({
  name: "coop.reconnect",
  doc: "Local co-op: a Local Player's gamepad is gone; reconnect one and press a button, or leave.",
  holdTicks: false,
  modal: true,
  dismissible: false,
  labelKey: "coop.reconnectTitle",
  mount(host: ScreenHost<ReconnectProps>) {
    const document = host.ui.document!;
    const element = (tag: string, className: string): UiElement => {
      const created = document.createElement(tag);
      created.setAttribute("class", className);
      return created;
    };
    host.element.classList.add("toy-dialog");
    const text = element("p", "toy-text");
    text.setAttribute("data-toy-screen-title", "");
    text.style.setProperty("color", "var(--toy-player-color)");
    host.element.style.setProperty(
      "--toy-player-color",
      `var(--toy-player-${host.props.slot + 1})`,
    );
    text.textContent = host.ui.localization.t("coop.reconnect", { n: host.props.slot + 1 });
    host.element.append(text);
    const list = element("ul", "toy-list toy-dialog__actions");
    list.setAttribute("role", "list");
    const leave = element("button", "toy-button toy-button--secondary");
    leave.setAttribute("type", "button");
    leave.setAttribute("data-toy-action", "leave");
    leave.setAttribute("tabindex", "0");
    leave.setAttribute("data-toy-text", "coop.leave");
    leave.addEventListener("click", () => host.props.leave());
    const item = element("li", "");
    item.append(leave);
    list.append(item);
    host.element.append(list);
    host.focusGroup(list, { orientation: "horizontal" });
  },
});

/** Applies the lost-device policy of one World. */
export class DeviceLostPrompts {
  readonly #world: World;
  readonly #policy: DeviceLostPolicy;
  /** Slots that need the HUD prompt (`pausePlayer`). */
  readonly promptSlots = new Set<LocalPlayerSlot>();
  #releaseHold: (() => void) | null = null;
  #screen: ScreenHandle | null = null;
  #screenSlot: LocalPlayerSlot | null = null;

  constructor(world: World, policy: DeviceLostPolicy) {
    this.#world = world;
    this.#policy = policy;
  }

  /** True while the `pauseGame` policy holds Ticks. */
  get holding(): boolean {
    return this.#releaseHold !== null;
  }

  /** Re-reads the Player list (call after `localPlayers.version` changed). */
  update(): void {
    const localPlayers = this.#world.resource("localPlayers");
    let lowestLost: LocalPlayerSlot | null = null;
    this.promptSlots.clear();
    for (const player of localPlayers.players) {
      if (player.state !== "deviceLost") continue;
      lowestLost ??= player.slot;
      if (this.#policy === "pausePlayer") this.promptSlots.add(player.slot);
    }
    if (this.#policy === "pauseGame") this.#pauseGame(lowestLost);
  }

  /** Releases the hold and closes the Screen (dispose). */
  dispose(): void {
    this.#pauseGame(null);
    this.promptSlots.clear();
  }

  #pauseGame(lost: LocalPlayerSlot | null): void {
    if (lost === null) {
      this.#releaseHold?.();
      this.#releaseHold = null;
      this.#closeScreen();
      return;
    }
    this.#releaseHold ??= this.#world.resource("time").hold(DEVICE_LOST_HOLD);
    if (this.#screenSlot === lost) return;
    this.#closeScreen();
    const ui = this.#world.resource("ui");
    if (ui.document === null) return;
    const localPlayers = this.#world.resource("localPlayers");
    this.#screen = ui.screens.push(reconnectScreen, {
      slot: lost,
      leave: () => {
        if (localPlayers.player(lost) !== null) localPlayers.leave(lost);
      },
    }, { player: 0 });
    this.#screenSlot = lost;
  }

  #closeScreen(): void {
    this.#screen?.close();
    this.#screen = null;
    this.#screenSlot = null;
  }
}
