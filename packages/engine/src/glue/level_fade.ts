/**
 * The browser Level fade (WLD-14, M04 §6.7, §14.5): the `engine-fade` Overlay slot, a full-screen
 * `div` (`pointer-events: none`, background `var(--toyart-fade, #1b1a2a)`) whose opacity follows
 * `level.fade`. LevelControl counts the fade in Ticks; the slot interpolates between the last two
 * Ticks' values by the Frame alpha, so the fade is smooth at any frame rate. UI is HTML/CSS, never
 * drawn into the canvas.
 *
 * Internal module: the browser Game handle creates one and updates it once per Frame.
 *
 * @module
 */

import type { World } from "@toyart/core";

/** The Overlay slot name (its `data-toyart-slot` attribute). */
export const LEVEL_FADE_SLOT = "engine-fade";

/** One Game's fade slot. */
export interface LevelFade {
  /** The slot element. */
  readonly element: HTMLElement;
  /** Read `level.fade` and set the opacity (once per Frame, after the Ticks of the Frame). */
  update(): void;
  /** Remove the slot. */
  dispose(): void;
}

/** Create the slot as the last child of `overlayRoot` (above the other Overlay UI). */
export function createLevelFade(world: World, overlayRoot: HTMLElement): LevelFade {
  const element = overlayRoot.ownerDocument.createElement("div");
  element.setAttribute("data-toyart-slot", LEVEL_FADE_SLOT);
  element.style.cssText =
    "position:absolute;inset:0;pointer-events:none;background:var(--toyart-fade, #1b1a2a);opacity:0;";
  overlayRoot.append(element);
  const time = world.resource("time");
  const level = world.resource("level");
  let tick = time.tick;
  let previous = level.fade;
  let current = level.fade;
  let shown = -1;
  return {
    element,
    update() {
      if (time.tick !== tick) {
        tick = time.tick;
        previous = current;
        current = level.fade;
      } else if (level.fade !== current) {
        previous = current = level.fade; // a change outside a Tick (a switch between Frames)
      }
      const opacity = interpolateFade(previous, current, time.alpha);
      if (opacity === shown) return;
      shown = opacity;
      element.style.opacity = String(opacity);
      element.style.visibility = opacity === 0 ? "hidden" : "visible";
    },
    dispose() {
      element.remove();
    },
  };
}

/** `previous + (current − previous) · alpha`, clamped to 0..1 and rounded to 1/1000. */
export function interpolateFade(previous: number, current: number, alpha: number): number {
  const a = Math.min(Math.max(alpha, 0), 1);
  const value = Math.min(Math.max(previous + (current - previous) * a, 0), 1);
  return Math.round(value * 1000) / 1000;
}
