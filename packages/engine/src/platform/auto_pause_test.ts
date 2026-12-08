/**
 * Auto-pause (CORE-17; M18 contract §6): a hidden page holds Ticks ("platform.hidden") only while
 * the Game is offline and `autoPause` is on, releases the hold on visible, and emits
 * `pageVisibilityChanged` either way. Also through a headless Game's real Tick holds.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame, defineLevel } from "../../mod.ts";
import { AUTO_PAUSE_HOLD, type AutoPauseHost, installAutoPause } from "./auto_pause.ts";

/** A fake document whose visibility the test flips. */
function fakeDocument() {
  const listeners = new Set<() => void>();
  return {
    visibilityState: "visible",
    addEventListener: (_type: string, listener: () => void) => void listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => void listeners.delete(listener),
    set(state: "visible" | "hidden") {
      this.visibilityState = state;
      for (const listener of listeners) listener();
    },
    get listeners() {
      return listeners.size;
    },
  };
}

function host(document: ReturnType<typeof fakeDocument>, state: { offline: boolean; on: boolean }) {
  const holds: string[] = [];
  const emitted: boolean[] = [];
  const auto: AutoPauseHost = {
    document,
    enabled: () => state.on,
    offline: () => state.offline,
    hold(reason) {
      holds.push(reason);
      return () => void holds.splice(holds.indexOf(reason), 1);
    },
    emitVisibility: (visible) => void emitted.push(visible),
  };
  return { auto, holds, emitted };
}

Deno.test("offline: hidden takes the platform.hidden hold, visible releases it", () => {
  const document = fakeDocument();
  const { auto, holds, emitted } = host(document, { offline: true, on: true });
  const stop = installAutoPause(auto);
  document.set("hidden");
  assertEquals(holds, [AUTO_PAUSE_HOLD]);
  document.set("hidden");
  assertEquals(holds.length, 1, "one hold per hidden period");
  document.set("visible");
  assertEquals(holds, []);
  assertEquals(emitted, [false, false, true]);
  document.set("hidden");
  stop();
  assertEquals([holds.length, document.listeners], [0, 0], "stop releases and unlistens");
});

Deno.test("online or with autoPause off nothing is held, but the event still fires", () => {
  for (const state of [{ offline: false, on: true }, { offline: true, on: false }]) {
    const document = fakeDocument();
    const { auto, holds, emitted } = host(document, state);
    installAutoPause(auto);
    document.set("hidden");
    document.set("visible");
    assertEquals(holds, [], JSON.stringify(state));
    assertEquals(emitted, [false, true]);
  }
});

Deno.test("the hold stops a Game's Ticks while hidden", async () => {
  const game = createGame({ headless: true, level: defineLevel({ name: "autoPauseTest" }) });
  await game.start();
  try {
    const document = fakeDocument();
    installAutoPause({
      document,
      enabled: () => game.platform.autoPause,
      offline: () => game.room.status === "offline",
      hold: (reason) => game.time.hold(reason),
      emitVisibility: (visible) => game.events.emit("pageVisibilityChanged", { visible }),
    });
    const events = game.events.reader("pageVisibilityChanged");
    document.set("hidden");
    assertEquals(game.time.holds, [AUTO_PAUSE_HOLD]);
    assertEquals(events.read(), [{ visible: false }]);
    document.set("visible");
    assertEquals(game.time.holds, []);
    events.dispose();
  } finally {
    game.stop();
  }
});
