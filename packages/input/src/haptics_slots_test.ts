/**
 * Haptics per Local Player (M20 §6): `play(effect, { slot })` rumbles that Player's pad, the queue
 * keeps the strongest request per pad per Frame, requests without a slot keep the M02 route (the
 * last used pad), `lastPlay.slot` records the option, and a bad slot fails with TAE3008.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createLocalPlayersHarness } from "./testing/local_players_harness.ts";
import type { FakeActuator } from "./testing/fakes.ts";

function actuator(t: ReturnType<typeof createLocalPlayersHarness>, pad: number): FakeActuator {
  return t.pads[pad]!.vibrationActuator!;
}

/** Slot 0 on pad 0, Player 2 on pad 1, Player 3 on no pad. */
function threePlayers() {
  const t = createLocalPlayersHarness({ max: 3 });
  t.tapPad(0);
  t.tapPad(1);
  t.local.join({ kind: "none" });
  return t;
}

Deno.test("play({ slot }) rumbles that Player's pad; the strongest request per pad wins", () => {
  const t = threePlayers();
  t.world.resource("haptics").play("tick", { slot: 1 });
  t.world.resource("haptics").play("thud", { slot: 1 });
  t.world.resource("haptics").play("tick", { slot: 0 });
  t.step(0);
  assertEquals(actuator(t, 1).effects.map((e) => e.strong), [0.8]);
  assertEquals(actuator(t, 0).effects.map((e) => e.weak), [0.45]);
  assertEquals(actuator(t, 2).effects, []);
});

Deno.test("without slot the last used pad rumbles; it shares the pad's strongest-per-Frame", () => {
  const t = threePlayers();
  t.step(0);
  const haptics = t.world.resource("haptics");
  // Pad 0 was used last by slot 0; the M02 route and { slot: 0 } both target pad 0.
  haptics.play("buzz");
  haptics.play("tick", { slot: 0 });
  haptics.play("tick", { slot: 1 });
  t.step(0);
  assertEquals(actuator(t, 0).effects.map((e) => e.duration), [300]);
  assertEquals(actuator(t, 1).effects.map((e) => e.duration), [40]);
});

Deno.test("a Player without a pad gets nothing; lastPlay records the slot", () => {
  const t = threePlayers();
  const haptics = t.world.resource("haptics");
  haptics.play("thud", { slot: 2 });
  assertEquals(haptics.lastPlay?.slot, 2);
  haptics.play("thud", { slot: 3 }); // not joined
  t.step(0);
  for (const pad of [0, 1, 2]) assertEquals(actuator(t, pad).effects, []);
  haptics.play("tick");
  assertEquals(haptics.lastPlay?.slot, null);
});

Deno.test("TAE3008 for a slot outside 0–3", () => {
  const t = threePlayers();
  for (const slot of [4, -1, 1.5, "1"]) {
    const error = assertThrows(() => t.world.resource("haptics").play("tick", { slot: slot as 0 }));
    assertEquals(isToyArtError(error) ? error.code : String(error), "TAE3008");
  }
});

Deno.test("stop() resets every pad that rumbled this session", () => {
  const t = threePlayers();
  const haptics = t.world.resource("haptics");
  haptics.play("thud", { slot: 0 });
  haptics.play("thud", { slot: 1 });
  t.step(0);
  haptics.stop();
  assertEquals([actuator(t, 0).resets, actuator(t, 1).resets], [1, 1]);
});
