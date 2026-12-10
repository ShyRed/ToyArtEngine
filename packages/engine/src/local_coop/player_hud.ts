/**
 * HUD panels per Local Player (M20 contract §10.2; lazy): `game.localPlayers.hud(slot)` is a
 * `.toy-player-hud` element (created by the eager facade) that this module mounts in the corner
 * Overlay Slot of its slot (`top-left`, `top-right`, `bottom-left`, `bottom-right` for slots 0–3)
 * while two or more Players are joined, and removes when its slot leaves or only one Player is
 * left, so single-Player HUDs are unchanged. Each mounted panel carries a number badge in the
 * Player Colour (`coop.playerNumber`, "P2") and, while that Player's device is lost under the
 * `pausePlayer` policy, the reconnect prompt (`coop.reconnect`, §4.4). The Game appends its own
 * widgets to the panel.
 *
 * Changes only when `localPlayers.version` changes; nothing is allocated per Frame otherwise.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { LocalPlayerSlot } from "@toyart/input";
import { localPlayerColorVariable, type OverlaySlotName, type UiElement } from "@toyart/ui";

/** The corner Overlay Slot of each slot. */
export const HUD_CORNERS: readonly OverlaySlotName[] = /* @__PURE__ */ Object.freeze([
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
]);

/** One slot's mounted panel. */
interface MountedPanel {
  readonly panel: UiElement;
  readonly unmount: () => void;
  prompt: UiElement | null;
}

/** The HUD panels of one World. */
export class PlayerHud {
  readonly #world: World;
  readonly #element: (slot: LocalPlayerSlot) => UiElement | null;
  readonly #mounted = new Map<LocalPlayerSlot, MountedPanel>();

  /** `element` returns the facade's panel of a slot (null without a ui document). */
  constructor(world: World, element: (slot: LocalPlayerSlot) => UiElement | null) {
    this.#world = world;
    this.#element = element;
  }

  /** The slots whose panels are mounted now. */
  get mountedSlots(): readonly LocalPlayerSlot[] {
    return [...this.#mounted.keys()];
  }

  /**
   * Mounts the panels of every joined slot while two or more Players are joined (else none) and
   * shows the reconnect prompt in the panels of `lostPrompts` slots. Call after a Player change.
   */
  update(lostPrompts: ReadonlySet<LocalPlayerSlot>): void {
    const players = this.#world.resource("localPlayers").players;
    const wanted = new Set<LocalPlayerSlot>();
    if (players.length >= 2) { for (const player of players) wanted.add(player.slot); }
    for (const [slot, mounted] of [...this.#mounted]) {
      if (wanted.has(slot)) continue;
      this.#setPrompt(mounted, slot, false);
      mounted.unmount();
      this.#mounted.delete(slot);
    }
    for (const slot of wanted) {
      let mounted = this.#mounted.get(slot);
      if (mounted === undefined) {
        const created = this.#mount(slot);
        if (created === null) continue;
        mounted = created;
        this.#mounted.set(slot, mounted);
      }
      this.#setPrompt(mounted, slot, lostPrompts.has(slot));
    }
  }

  /** Removes every panel (dispose). */
  dispose(): void {
    for (const [slot, mounted] of this.#mounted) {
      this.#setPrompt(mounted, slot, false);
      mounted.unmount();
    }
    this.#mounted.clear();
  }

  #mount(slot: LocalPlayerSlot): MountedPanel | null {
    const panel = this.#element(slot);
    const ui = this.#world.resource("ui");
    if (panel === null || ui.document === null) return null;
    panel.style.setProperty("--toy-player-color", `var(${localPlayerColorVariable(slot)})`);
    if (panel.querySelector(".toy-player-number") === null) {
      const number = ui.document.createElement("span");
      number.classList.add("toy-player-number");
      number.style.setProperty("background", "var(--toy-player-color)");
      number.textContent = ui.localization.t("coop.playerNumber", { n: slot + 1 });
      panel.prepend(number);
    }
    const unmount = ui.mount(HUD_CORNERS[slot], panel);
    return { panel, unmount, prompt: null };
  }

  #setPrompt(mounted: MountedPanel, slot: LocalPlayerSlot, on: boolean): void {
    if (!on) {
      mounted.prompt?.remove();
      mounted.prompt = null;
      return;
    }
    if (mounted.prompt !== null) return;
    const ui = this.#world.resource("ui");
    if (ui.document === null) return;
    const prompt = ui.document.createElement("p");
    prompt.classList.add("toy-player-prompt");
    prompt.setAttribute("role", "status");
    prompt.style.setProperty("color", "var(--toy-player-color)");
    prompt.textContent = ui.localization.t("coop.reconnect", { n: slot + 1 });
    mounted.panel.append(prompt);
    mounted.prompt = prompt;
  }
}
