/**
 * Per-Player parts counters (M20 §13.3): with two Players, each Player's HUD panel
 * (`game.localPlayers.hud(slot)`, in that Player's corner and colour) shows how many gears that
 * Player collected ("3 parts", German "3 Teile"). The shared counter in the top-right corner keeps
 * counting every gear. The engine shows a Player's panel only while two or more Players are joined,
 * so the counters cost nothing alone.
 *
 * @module
 */

import { hudCounter, type LocalPlayerSlot, type UiElement, type UiRuntime } from "@toyart/engine";

/** The part of `game.localPlayers` the counters use. */
export interface PlayerPanels {
  readonly max: number;
  /** The HUD panel of a slot (`game.localPlayers.hud`). */
  hud(slot: LocalPlayerSlot): HTMLElement;
}

/** Element class of a per-Player counter (tests find it by this class). */
export const PLAYER_PARTS_CLASS = "demo-player-parts";

/**
 * Appends one counter per possible Local Player (`max`) to its HUD panel; returns the function that
 * removes them. Call once after `game.start()`.
 */
export function mountPlayerParts(ui: UiRuntime, panels: PlayerPanels): () => void {
  const removers: (() => void)[] = [];
  for (let slot = 0; slot < panels.max; slot++) {
    const counter = hudCounter(ui, {
      key: "hud.playerParts", // "{count, plural, one {# part} other {# parts}}"
      count: (world) => world.resource("progress").collectedBySlot[slot],
      label: `demo.parts.p${slot + 1}`,
    });
    counter.element.setAttribute("class", `toy-counter ${PLAYER_PARTS_CLASS}`);
    const panel = panels.hud(slot as LocalPlayerSlot) as unknown as UiElement;
    panel.append(counter.element);
    removers.push(() => {
      counter.element.remove();
      counter.dispose();
    });
  }
  return () => {
    for (const remove of removers) remove();
  };
}
