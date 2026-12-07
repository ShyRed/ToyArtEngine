/**
 * Example "collectibles" headless: a coin within the magnet radius flies to the Player Character
 * and is collected into the local tally; the gem is hidden on pickup and comes back after
 * `respawnS`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { teleport } from "@toyart/engine";
import { named, simulateUntil, startExample } from "../example_test_world.ts";
import { collectiblesExample, RING_RADIUS_M } from "./collectibles.ts";

Deno.test("collectibles: the magnet pulls a coin in and the tally counts it", async () => {
  const test = await startExample(collectiblesExample);
  try {
    const coin = named(test, "coin0"); // on +X at the ring radius
    teleport(test.world, test.player(), { x: RING_RADIUS_M - 1.5, y: 0.5, z: 0 });
    const items = test.world.resource("kitItems");
    assert(simulateUntil(test, () => items.count("coin") === 1, 120), "the coin was collected");
    assertEquals(test.world.get(coin.id), undefined, "a coin without respawnS is despawned");
    const collected = test.events("itemCollected");
    assertEquals(collected.map((event) => [event.item, event.count, event.confirmed]), [
      ["coin", 1, true],
    ]);
  } finally {
    await test.dispose();
  }
});

Deno.test("collectibles: the gem hides on pickup and returns after respawnS", async () => {
  const test = await startExample(collectiblesExample);
  try {
    const gem = named(test, "gem");
    const items = test.world.resource("kitItems");
    teleport(test.world, test.player(), { x: 0, y: 0.5, z: 0.4 });
    assert(simulateUntil(test, () => items.count("gem") === 1, 30));
    assert(test.world.get(gem.id) !== undefined, "kept for its respawn");
    assert(gem.hidden !== undefined, "hidden while away");
    teleport(test.world, test.player(), { x: 0, y: 0.5, z: 6 });
    test.stepSeconds(3.2);
    assertEquals(gem.hidden, undefined, "back after 3 s");
  } finally {
    await test.dispose();
  }
});
