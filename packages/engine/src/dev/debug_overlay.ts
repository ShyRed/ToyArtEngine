/**
 * The DEV-08 debug overlay (§8.4 of the M01 contract, §10.4 of the M02 contract): a small HTML
 * panel in the Overlay's `dev` layer (M05 §4.1, a content-sized stack at the top right), toggled
 * with F3 or `game.debug.overlay`. F4 toggles the physics debug view (`physics.debugView`, also
 * `game.debug.physics`). The rows it shows are listed in `debug_overlay_panel.ts`; it writes the
 * DOM at most 4 times per second.
 *
 * This module is the eager part: the panel element, its visibility, the F3/F4 keys and the Tick
 * count. The rows load with `import()` the first time the overlay shows, so a Game whose overlay
 * stays hidden (a production Game without `debug`) never loads them (M24 §5, PERF-21). The panel
 * element exists from the start, hidden until its rows are there.
 *
 * Internal module: engine's `engine.overlay` System (postRender) calls `update()` every Frame.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import type { OverlayPanel, OverlaySource } from "./debug_overlay_panel.ts";

export type { OverlaySource } from "./debug_overlay_panel.ts";

/** The overlay as engine drives it. */
export interface DebugOverlay {
  /** Shown or hidden; showing refreshes at once (once the rows are loaded). */
  visible: boolean;
  /** Called every Frame by `engine.overlay`; writes the DOM at most 4 times per second. */
  update(): void;
  /** Remove the panel and the F3 listener. */
  dispose(): void;
}

/** Minimum milliseconds between two DOM writes (4 per second). */
export const OVERLAY_WRITE_INTERVAL_MS = 250;

const log = getLogger("engine");

/**
 * Create the overlay inside `root` (the ui runtime's `dev` layer; it stacks with the dev console
 * and the dev tools panel). `bindDebugKeys` adds a window keydown listener: F3 toggles the panel,
 * F4 toggles the physics debug view.
 */
export function createDebugOverlay(
  root: HTMLElement,
  source: OverlaySource,
  options: { readonly visible: boolean; readonly bindDebugKeys: boolean },
): DebugOverlay {
  const document = root.ownerDocument;
  const panel = document.createElement("div");
  panel.setAttribute("data-toyart-debug-overlay", "");
  panel.hidden = true;
  root.append(panel);

  let visible = options.visible;
  let rows: OverlayPanel | null = null;
  let loading = false;
  let disposed = false;
  let lastWrite = -Infinity;
  let previousTick = source.time.tick;
  let ticksLastFrame = 0;

  const write = () => {
    lastWrite = performance.now();
    rows?.write();
  };

  const loadRows = () => {
    loading = true;
    import("./debug_overlay_panel.ts").then(({ createOverlayPanel }) => {
      if (disposed) return;
      rows = createOverlayPanel(panel, source, () => ticksLastFrame);
      applyVisibility();
    }, (error: unknown) => {
      loading = false; // the next show tries again
      log.warn("the debug overlay rows did not load", { error: String(error) });
    });
  };

  const applyVisibility = () => {
    panel.hidden = !visible || rows === null;
    if (!visible) return;
    if (rows !== null) write();
    else if (!loading) loadRows();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const key = debugKey(event);
    if (key === null) return;
    event.preventDefault(); // F3 is the browser's "find next", F4 closes windows in some browsers
    if (key === "F4") {
      if (source.physics !== undefined) source.physics.debugView = !source.physics.debugView;
      return;
    }
    visible = !visible;
    applyVisibility();
  };
  const view = document.defaultView;
  if (options.bindDebugKeys) view?.addEventListener("keydown", onKeyDown);

  applyVisibility();

  return {
    get visible() {
      return visible;
    },
    set visible(value: boolean) {
      if (value === visible) return;
      visible = value;
      applyVisibility();
    },
    update() {
      const tick = source.time.tick;
      ticksLastFrame = tick - previousTick;
      previousTick = tick;
      if (!visible || rows === null || performance.now() - lastWrite < OVERLAY_WRITE_INTERVAL_MS) {
        return;
      }
      write();
    },
    dispose() {
      disposed = true;
      if (options.bindDebugKeys) view?.removeEventListener("keydown", onKeyDown);
      panel.remove();
    },
  };
}

/** "F3" (overlay), "F4" (physics debug view) or null for any other key. */
export function debugKey(
  event: { readonly code?: string; readonly key?: string },
): "F3" | "F4" | null {
  if (event.code === "F3" || event.key === "F3") return "F3";
  if (event.code === "F4" || event.key === "F4") return "F4";
  return null;
}
