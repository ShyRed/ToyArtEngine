/**
 * `game.debug.overlay` reports what the overlay shows, also after F3 toggled it (§8.4), and
 * `game.debug.wireframe` drives the renderer (M05 §15.2).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { DebugDraw } from "@toyart/core";
import { createDebugHandle } from "./debug_handle.ts";
import type { DebugOverlay } from "./debug_overlay.ts";

/** A profiler switch stand-in: F3 is simulated by writing `visible` directly. */
function fakeOverlay(visible: boolean): DebugOverlay {
  return {
    visible,
    source: {} as DebugOverlay["source"],
    ticksLastFrame: 0,
    update() {},
    onRefresh: () => () => {},
    onVisibleChange: () => () => {},
    dispose() {},
  };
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

Deno.test("game.debug.wireframe sets and reads the renderer's wireframe (DEV-20)", () => {
  const renderer = {
    wireframe: false,
    setWireframe(on: boolean) {
      this.wireframe = on;
    },
  };
  const debug = createDebugHandle({ current: null }, false, draw, undefined, renderer);
  assertEquals(debug.wireframe, false);
  debug.wireframe = true;
  assertEquals(renderer.wireframe, true);
  renderer.wireframe = false; // e.g. the console's `wireframe off` on the renderer itself
  assertEquals(debug.wireframe, false, "the renderer is the source of truth");

  const plain = createDebugHandle({ current: null }, false, draw);
  plain.wireframe = true;
  assertEquals(plain.wireframe, true, "without a renderer the value is kept");
});
