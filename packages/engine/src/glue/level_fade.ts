/**
 * The browser Level fade (WLD-14, M04 §6.7, §14.5; M05 §4.1): the Overlay's `fade` layer, a
 * full-screen, non-interactive element marked `data-toyart-slot="engine-fade"` (background
 * `var(--toy-fade, #1b1a2a)`), whose opacity follows `level.fade`. LevelControl counts the fade in
 * Ticks; the layer interpolates between the last two Ticks' values by the Frame alpha, so the fade
 * is smooth at any frame rate. UI is HTML/CSS, never drawn into the canvas.
 *
 * Since M16 (§6.3) the layer shows max(`level.fade`, `screenFade.value`): the Gameplay Kit's
 * respawn fade (an optional Resource; Games without the kit fade exactly as before).
 *
 * Internal module: the browser Game handle creates one on the ui runtime's `fade` layer and updates
 * it once per Frame.
 *
 * @module
 */

import type { ResourceName, World } from "@toyart/core";

/** The Overlay slot name (the `data-toyart-slot` attribute of the fade layer). */
export const LEVEL_FADE_SLOT = "engine-fade";

/** The part of the fade layer element the fade writes. */
export interface FadeElement {
  setAttribute(name: string, value: string): void;
  readonly style: { opacity: string; visibility: string; background: string };
}

/** One Game's Level fade. */
export interface LevelFade {
  /** The fade layer element. */
  readonly element: FadeElement;
  /** Read `level.fade` and set the opacity (once per Frame, after the Ticks of the Frame). */
  update(): void;
  /** Stop driving the layer and clear what the fade wrote (the Overlay removes the layer itself). */
  dispose(): void;
}

/**
 * Drive `layer` (the ui runtime's `fade` layer, which covers the Overlay above the HUD and below
 * Screens) from `level.fade`.
 */
export function createLevelFade(world: World, layer: FadeElement): LevelFade {
  layer.setAttribute("data-toyart-slot", LEVEL_FADE_SLOT);
  layer.style.background = "var(--toy-fade, #1b1a2a)";
  layer.style.opacity = "0";
  layer.style.visibility = "hidden";
  const time = world.resource("time");
  const fadeOf = combinedFade(world);
  let tick = time.tick;
  let previous = fadeOf();
  let current = previous;
  let shown = -1;
  return {
    element: layer,
    update() {
      const fade = fadeOf();
      if (time.tick !== tick) {
        tick = time.tick;
        previous = current;
        current = fade;
      } else if (fade !== current) {
        previous = current = fade; // a change outside a Tick (a switch between Frames)
      }
      const opacity = interpolateFade(previous, current, time.alpha);
      if (opacity === shown) return;
      shown = opacity;
      layer.style.opacity = String(opacity);
      layer.style.visibility = opacity === 0 ? "hidden" : "visible";
    },
    dispose() {
      layer.style.opacity = "0";
      layer.style.visibility = "hidden";
    },
  };
}

/** The optional Resource the Gameplay Kit's checkpoints Plugin registers (M16 §6.3). */
export const SCREEN_FADE_RESOURCE = "screenFade";

/**
 * A reader of the fade the layer shows: `level.fade`, or max(`level.fade`, `screenFade.value`)
 * when the `screenFade` Resource is registered. Allocation-free per call.
 */
export function combinedFade(world: World): () => number {
  const level = world.resource("level");
  const registered = world.registry.resources().some((resource) =>
    resource.name === SCREEN_FADE_RESOURCE
  );
  if (!registered) return () => level.fade;
  // Read by name: engine glue never imports the opt-in kit entry (M16 §2.2).
  const screenFade = world.resource(SCREEN_FADE_RESOURCE as ResourceName) as unknown as {
    readonly value: number;
  };
  return () => Math.max(level.fade, screenFade.value);
}

/** `previous + (current − previous) · alpha`, clamped to 0..1 and rounded to 1/1000. */
export function interpolateFade(previous: number, current: number, alpha: number): number {
  const a = Math.min(Math.max(alpha, 0), 1);
  const value = Math.min(Math.max(previous + (current - previous) * a, 0), 1);
  return Math.round(value * 1000) / 1000;
}
