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

/**
 * `game.debug`: `overlay` shows or hides the F3 panel; `physics` the physics debug view;
 * `wireframe` the renderer's wireframe mode; `draw` is the Resource "debugDraw".
 */
export interface DebugHandle {
  /** Whether the debug overlay is shown. Setting it shows or hides the panel (like F3). */
  overlay: boolean;
  /** Mirrors physics.debugView (F4 toggles it when debug is on). */
  physics: boolean;
  /** Since M05 (DEV-20): wireframe on every toy material and hull (`renderer.setWireframe`). */
  wireframe: boolean;
  /** Debug drawing (Resource "debugDraw"). */
  readonly draw: DebugDraw;
}

/**
 * Create `game.debug`. `overlayRef.current` is the live overlay (null before start and after stop);
 * while it is null the handle remembers the value, which start() passes to the new overlay.
 * `wireframe` reads and sets `renderer.wireframe` (a renderer without it keeps the value only).
 */
export function createDebugHandle(
  overlayRef: { readonly current: DebugOverlay | null },
  initiallyVisible: boolean,
  draw: DebugDraw,
  physics?: { debugView: boolean },
  renderer?: { readonly wireframe?: boolean; setWireframe?(on: boolean): void },
): DebugHandle {
  let remembered = initiallyVisible;
  let physicsView = false; // used only without a physics Resource
  let wireframe = false;
  return {
    get wireframe() {
      return renderer?.wireframe ?? wireframe;
    },
    set wireframe(on: boolean) {
      wireframe = on;
      renderer?.setWireframe?.(on);
    },
    get physics() {
      return physics?.debugView ?? physicsView;
    },
    set physics(on: boolean) {
      if (physics === undefined) physicsView = on;
      else physics.debugView = on;
    },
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
