/**
 * `game.debug` of browser Games (§8.4 of docs/architecture/m01-runtime-api.md): the debug overlay
 * switch and debug drawing.
 *
 * The overlay can be toggled two ways, with F3 (handled inside the overlay) and with
 * `game.debug.overlay`. The overlay itself is the source of truth while it exists, so the getter
 * always reports what the panel shows.
 *
 * Internal module.
 *
 * @module
 */

import type { DebugDraw } from "@toyart/core";
import type { DebugOverlay } from "./debug_overlay.ts";

/** `game.debug`: `overlay` shows or hides the F3 panel; `draw` is the Resource "debugDraw". */
export interface DebugHandle {
  /** Whether the debug overlay is shown. Setting it shows or hides the panel (like F3). */
  overlay: boolean;
  /** Debug drawing (Resource "debugDraw"). */
  readonly draw: DebugDraw;
}

/**
 * Create `game.debug`. `overlayRef.current` is the live overlay (null before start and after stop);
 * while it is null the handle remembers the value, which start() passes to the new overlay.
 */
export function createDebugHandle(
  overlayRef: { readonly current: DebugOverlay | null },
  initiallyVisible: boolean,
  draw: DebugDraw,
): DebugHandle {
  let remembered = initiallyVisible;
  return {
    get overlay() {
      const overlay = overlayRef.current;
      if (overlay !== null) remembered = overlay.visible; // F3 toggles the overlay directly
      return remembered;
    },
    set overlay(visible: boolean) {
      remembered = visible;
      const overlay = overlayRef.current;
      if (overlay !== null) overlay.visible = visible;
    },
    draw,
  };
}
