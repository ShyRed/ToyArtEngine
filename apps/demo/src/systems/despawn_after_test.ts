/**
 * Tests of the demo's `despawnAfter` Component and System (M03 contract §13.5).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame } from "@toyart/engine";
import { demoPlugin } from "../demo_plugin.ts";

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
