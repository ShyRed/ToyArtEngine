/**
 * The Open World loading hint (M13 §8.5, WLD-17): a non-blocking Overlay element
 * `[data-toyart-loading-hint]` (`aria-live="polite"`) with the String Table text
 * `engine.openWorld.loadingHint`, shown while an owned Entity has been held at a Chunk border for
 * 300 ms and hidden when nothing is held. UI is HTML/CSS in the Overlay, never the canvas; headless
 * Games without a ui document show nothing.
 *
 * Internal module.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { UiElement } from "@toyart/ui";
import { ENGINE_STRINGS } from "../net/engine_strings.ts";
import { hasResource } from "./open_world_sources.ts";

/** The String Table key of the hint. */
export const LOADING_HINT_KEY = "engine.openWorld.loadingHint";

interface HintState {
  element: UiElement | null;
  unmount: () => void;
  shown: boolean;
}

const hints = new WeakMap<World, HintState>();

/** Shows or hides the hint (creates it on first show). */
export function updateLoadingHint(world: World, show: boolean): void {
  let state = hints.get(world);
  if (state === undefined) {
    if (!show) return;
    state = { element: null, unmount: () => {}, shown: false };
    hints.set(world, state);
  }
  if (state.shown === show) return;
  if (state.element === null && !createHint(world, state)) return;
  state.shown = show;
  state.element!.toggleAttribute("hidden", !show);
}

/** The hint element of `world` (tests), or null before it was first shown. */
export function loadingHintOf(world: World): UiElement | null {
  return hints.get(world)?.element ?? null;
}

function createHint(world: World, state: HintState): boolean {
  if (!hasResource(world, "ui")) return false;
  const ui = world.resource("ui");
  const document = ui.document;
  if (document === null) return false;
  const element = document.createElement("div");
  element.setAttribute("data-toyart-loading-hint", "");
  element.setAttribute("role", "status");
  element.setAttribute("aria-live", "polite");
  const localization = ui.localization;
  element.textContent = localization.has(LOADING_HINT_KEY)
    ? localization.t(LOADING_HINT_KEY)
    : ENGINE_STRINGS[LOADING_HINT_KEY];
  element.toggleAttribute("hidden", true);
  state.element = element;
  state.unmount = ui.mount("bottom", element);
  return true;
}
