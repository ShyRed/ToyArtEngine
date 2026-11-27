/**
 * `game.debug.overlay` reports what the overlay shows, also after F3 toggled it (§8.4).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { DebugDraw } from "@toyart/core";
import { createDebugHandle } from "./debug_handle.ts";
import type { DebugOverlay } from "./debug_overlay.ts";

/** An overlay stand-in: F3 is simulated by writing `visible` directly. */
function fakeOverlay(visible: boolean): DebugOverlay {
  return { visible, update() {}, dispose() {} };
}

const draw = {} as DebugDraw;

Deno.test("game.debug.overlay follows F3 toggles made inside the overlay", () => {
  const overlayRef: { current: DebugOverlay | null } = { current: null };
  const debug = createDebugHandle(overlayRef, true, draw);
  assertEquals(debug.overlay, true, "before start: the initial value");

  const overlay = fakeOverlay(debug.overlay);
  overlayRef.current = overlay;
  overlay.visible = false; // F3
  assertEquals(debug.overlay, false);

  debug.overlay = true;
  assertEquals(overlay.visible, true, "the setter shows the panel");
  overlay.visible = false; // F3 again
  assertEquals(debug.overlay, false);

  overlayRef.current = null; // stop() disposed the overlay
  assertEquals(debug.overlay, false, "the last value is remembered");
  debug.overlay = true;
  assertEquals(debug.overlay, true);
});
