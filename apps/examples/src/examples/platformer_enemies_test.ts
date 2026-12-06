/**
 * Example "platformer-enemies" headless: the ground beetle patrols, a Player Character falling onto
 * it stomps it (bounce, `stomped`, defeat and despawn), and walking into the shelf beetle hurts the
 * Player Character with contact damage.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { teleport } from "@toyart/engine";
import { named, simulateUntil, startExample } from "../example_test_world.ts";
import { BEETLE_HOMES, platformerEnemiesExample } from "./platformer_enemies.ts";

Deno.test("platformer-enemies: the beetle patrols and a fall onto it stomps it", async () => {
  const test = await startExample(platformerEnemiesExample);
  try {
    const beetle = named(test, "groundBeetle");
    test.stepSeconds(1);
    assert(Math.abs(beetle.transform!.position.x - BEETLE_HOMES.groundBeetle.x) > 0.1, "patrols");

    const { x } = beetle.transform!.position;
    teleport(test.world, test.player(), { x, y: 2.5, z: 0 });
    assert(simulateUntil(test, () => test.events("stomped").length > 0, 120), "stomped");
    assertEquals(test.events("stomped")[0].enemy, beetle.id);
    assertEquals(test.events("died").map((event) => event.kind), ["stomp"]);
    assert(simulateUntil(test, () => test.world.get(beetle.id) === undefined, 60), "despawned");
    assertEquals(test.world.get(test.player())!.health!.current, 3, "a stomp does not hurt");
  } finally {
    await test.dispose();
  }
});

Deno.test("platformer-enemies: touching a beetle from the side hurts", async () => {
  const test = await startExample(platformerEnemiesExample);
  try {
    const player = test.player();
    const beetle = named(test, "groundBeetle");
    const { x } = beetle.transform!.position;
    teleport(test.world, player, { x: x - 0.7, y: 0.5, z: 0 });
    test.axis("move", 1, 0);
    assert(simulateUntil(test, () => test.events("damaged").length > 0, 60), "hurt");
    const [hurt] = test.events("damaged");
    assertEquals([hurt.target, hurt.kind], [player, "contact"]);
    assertEquals(test.world.get(player)!.health!.current, 2);
  } finally {
    await test.dispose();
  }
});
