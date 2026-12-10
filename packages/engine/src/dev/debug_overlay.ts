/**
 * The eager part of the profiler (M22 §12.2; the DEV-08 debug overlay of M01 §8.4 and M02 §10.4
 * until M22): whether the profiler panel is shown (`game.debug.overlay`, F3), the Tick count of the
 * last Frame and the refresh clock of the panel, plus F4, which toggles the physics debug view
 * (`physics.debugView`, also `game.debug.physics`).
 *
 * The compact top-right overlay of M01 is gone: the rows live in the profiler panel
 * (`panels/profiler_panel.ts`), which mounts in the Tool Dock outside Edit Mode and in the
 * editor's docks in Edit Mode. That panel loads with the dev panels behind the literal dev gate
 * (dev and automation builds), so a production Game keeps only this module: setting `visible`
 * there is remembered and shows nothing.
 *
 * Internal module: engine's `engine.overlay` System (postRender) calls `update()` every Frame; the
 * dev keys (`glue/ui_wiring.ts`) toggle `visible` on F3 and show the panel when it turns true.
 *
 * @module
 */

import type { OverlaySource } from "./profiler_rows.ts";

export type { OverlaySource } from "./profiler_rows.ts";

/** The profiler switch and refresh clock as engine and the profiler panel drive it. */
export interface DebugOverlay {
  /** The profiler panel is shown (F3, `game.debug.overlay`); setting it tells the listeners. */
  visible: boolean;
  /** What the profiler panel reads. */
  readonly source: OverlaySource;
  /** Ticks the last Frame ran (counted by `update()`). */
  readonly ticksLastFrame: number;
  /** Called every Frame by `engine.overlay`: counts Ticks and refreshes panels at most 4 per second. */
  update(): void;
  /** Calls `listener` at most 4 times per second while registered (a mounted profiler panel). */
  onRefresh(listener: () => void): () => void;
  /** Calls `listener` after every change of `visible`; returns the unsubscribe. */
  onVisibleChange(listener: (visible: boolean) => void): () => void;
  /** Removes the F4 listener and every listener. */
  dispose(): void;
}

/** Minimum milliseconds between two refreshes of the profiler panel (4 per second). */
export const OVERLAY_WRITE_INTERVAL_MS = 250;

/** Where F4 is heard (the container's window). */
export interface DebugKeyTarget {
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
}

/**
 * Creates the profiler switch over `source`. With `bindDebugKeys`, F4 on `keyboard` toggles the
 * physics debug view (F3 belongs to the dev keys since M22).
 */
export function createDebugOverlay(
  keyboard: DebugKeyTarget | null,
  source: OverlaySource,
  options: { readonly visible: boolean; readonly bindDebugKeys: boolean },
): DebugOverlay {
  let visible = options.visible;
  let lastWrite = -Infinity;
  let previousTick = source.time.tick;
  let ticksLastFrame = 0;
  const refreshers = new Set<() => void>();
  const visibleListeners = new Set<(visible: boolean) => void>();

  const onKeyDown = (event: Event) => {
    if (debugKey(event as KeyboardEvent) !== "F4") return;
    event.preventDefault(); // F4 closes windows in some browsers
    if (source.physics !== undefined) source.physics.debugView = !source.physics.debugView;
  };
  if (options.bindDebugKeys) keyboard?.addEventListener("keydown", onKeyDown);

  return {
    get visible() {
      return visible;
    },
    set visible(value: boolean) {
      if (value === visible) return;
      visible = value;
      for (const listener of [...visibleListeners]) listener(value);
    },
    source,
    get ticksLastFrame() {
      return ticksLastFrame;
    },
    update() {
      const tick = source.time.tick;
      ticksLastFrame = tick - previousTick;
      previousTick = tick;
      if (refreshers.size === 0 || performance.now() - lastWrite < OVERLAY_WRITE_INTERVAL_MS) {
        return;
      }
      lastWrite = performance.now();
      for (const refresh of [...refreshers]) refresh();
    },
    onRefresh(listener) {
      refreshers.add(listener);
      return () => void refreshers.delete(listener);
    },
    onVisibleChange(listener) {
      visibleListeners.add(listener);
      return () => void visibleListeners.delete(listener);
    },
    dispose() {
      if (options.bindDebugKeys) keyboard?.removeEventListener("keydown", onKeyDown);
      refreshers.clear();
      visibleListeners.clear();
    },
  };
}

/** "F3" (profiler), "F4" (physics debug view) or null for any other key. */
export function debugKey(
  event: { readonly code?: string; readonly key?: string },
): "F3" | "F4" | null {
  if (event.code === "F3" || event.key === "F3") return "F3";
  if (event.code === "F4" || event.key === "F4") return "F4";
  return null;
}
