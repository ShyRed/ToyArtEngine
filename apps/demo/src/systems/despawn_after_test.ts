/**
 * Tests of the demo's `despawnAfter` Component and System (M03 contract §13.5).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame } from "@toyart/engine";
import { demoPlugin } from "../demo_plugin.ts";
import { ticksFor } from "./despawn_after.ts";

Deno.test("ticksFor: the pickup squash (0.15 s + 0.12 s) is 16 Ticks at 60 Hz, never below 1", () => {
  assertEquals(ticksFor(0.15 + 0.12, 1 / 60), 16);
  assertEquals(ticksFor(0.5, 1 / 30), 15);
  assertEquals(ticksFor(0, 1 / 60), 1);
});

Deno.test("demo.despawnAfter despawns an Entity after exactly `ticks` Ticks", async () => {
  const game = createGame({ headless: true, plugins: [demoPlugin] });
  await game.start();
  const doomed = game.world.spawn({ name: { value: "doomed" }, despawnAfter: { ticks: 3 } });
  const kept = game.world.spawn({ name: { value: "kept" } });
  game.step(2);
  assertEquals(game.world.isAlive(doomed), true);
  assertEquals(doomed.despawnAfter.ticks, 1);
  game.step(1);
  assertEquals(game.world.isAlive(doomed), false);
  assertEquals(game.world.isAlive(kept), true);
  game.stop();
});
