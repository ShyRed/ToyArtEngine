/**
 * `game.debug` of browser Games (§8.4 of docs/architecture/m01-runtime-api.md): the profiler switch
 * (the debug overlay until M22) and debug drawing.
 *
 * The profiler panel (M22 §12.2) can be toggled two ways, with F3 (the dev keys) and with
 * `game.debug.overlay`. The profiler switch is the source of truth while it exists, so the getter
 * always reports what the Tool Dock shows. It starts hidden; dev and automation builds restore a
 * stored Tool Dock with the profiler tab open. Production builds have no profiler panel: the
 * value is only remembered there.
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
  /** Whether the profiler panel is open. Setting it opens or closes the panel (like F3). */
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
      if (overlay !== null) remembered = overlay.visible; // F3 toggles the switch directly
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
