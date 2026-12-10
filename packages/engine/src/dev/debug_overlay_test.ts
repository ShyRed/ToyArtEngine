/**
 * The eager profiler switch (M22 §12.2): `update()` counts the Ticks of the last Frame and
 * refreshes registered panels at most 4 times per second; `visible` tells its listeners only on a
 * change; F4 toggles the physics debug view (F3 is the dev keys'), and nothing is bound without
 * `bindDebugKeys`.
 */

import { assertEquals } from "@std/assert";
import {
  createDebugOverlay,
  OVERLAY_WRITE_INTERVAL_MS,
  type OverlaySource,
} from "./debug_overlay.ts";

/** A source with just enough for the switch (a Tick counter and a physics debug view). */
function fakeSource(time: { tick: number }, physics: { debugView: boolean }): OverlaySource {
  return {
    time: {
      get tick() {
        return time.tick;
      },
    },
    physics,
  } as unknown as OverlaySource;
}

/** A keyboard stand-in with keydown listeners. */
function fakeKeyboard() {
  const listeners = new Set<(event: Event) => void>();
  return {
    listeners,
    addEventListener: (_type: string, listener: (event: Event) => void) =>
      void listeners.add(listener),
    removeEventListener: (_type: string, listener: (event: Event) => void) =>
      void listeners.delete(listener),
    press(code: string) {
      const event = { code, defaultPrevented: false, preventDefault: () => {} };
      event.preventDefault = () => void (event.defaultPrevented = true);
      for (const listener of [...listeners]) listener(event as never);
      return event;
    },
  };
}

Deno.test("update() counts Ticks and refreshes panels at most 4 times per second", async () => {
  const time = { tick: 0 };
  const overlay = createDebugOverlay(null, fakeSource(time, { debugView: false }), {
    visible: false,
    bindDebugKeys: false,
  });
  time.tick = 3;
  overlay.update();
  assertEquals(overlay.ticksLastFrame, 3);
  let refreshes = 0;
  const stop = overlay.onRefresh(() => refreshes++);
  overlay.update();
  overlay.update();
  assertEquals([refreshes, overlay.ticksLastFrame], [1, 0], "one refresh per interval");
  await new Promise((resolve) => setTimeout(resolve, OVERLAY_WRITE_INTERVAL_MS + 20));
  overlay.update();
  assertEquals(refreshes, 2);
  stop();
  await new Promise((resolve) => setTimeout(resolve, OVERLAY_WRITE_INTERVAL_MS + 20));
  overlay.update();
  assertEquals(refreshes, 2, "an unregistered panel is not refreshed");
  overlay.dispose();
});

Deno.test("visible tells its listeners once per change", () => {
  const overlay = createDebugOverlay(null, fakeSource({ tick: 0 }, { debugView: false }), {
    visible: false,
    bindDebugKeys: false,
  });
  const seen: boolean[] = [];
  overlay.onVisibleChange((visible) => seen.push(visible));
  overlay.visible = true;
  overlay.visible = true;
  overlay.visible = false;
  assertEquals(seen, [true, false]);
  overlay.dispose();
  overlay.visible = true;
  assertEquals(seen, [true, false], "dispose removes the listeners");
});

Deno.test("F4 toggles the physics debug view; F3 is left to the dev keys", () => {
  const physics = { debugView: false };
  const keyboard = fakeKeyboard();
  const overlay = createDebugOverlay(keyboard, fakeSource({ tick: 0 }, physics), {
    visible: false,
    bindDebugKeys: true,
  });
  assertEquals(keyboard.press("F4").defaultPrevented, true);
  assertEquals(physics.debugView, true);
  assertEquals(keyboard.press("F3").defaultPrevented, false);
  assertEquals(overlay.visible, false);
  overlay.dispose();
  assertEquals(keyboard.listeners.size, 0);

  const unbound = createDebugOverlay(keyboard, fakeSource({ tick: 0 }, physics), {
    visible: false,
    bindDebugKeys: false,
  });
  assertEquals(keyboard.listeners.size, 0, "no keys without debug");
  unbound.dispose();
});
