/**
 * Example "health-and-damage" headless: three hits (spaced past the invulnerability window) defeat
 * the dummy, which is despawned after `defeatDelayS`; the thorns hurt the Player Character once
 * per entry and push it away.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { teleport } from "@toyart/engine";
import { named, simulateUntil, startExample } from "../example_test_world.ts";
import { healthAndDamageExample } from "./health_and_damage.ts";

Deno.test("health-and-damage: three hits defeat the dummy", async () => {
  const test = await startExample(healthAndDamageExample);
  try {
    const dummy = named(test, "dummy");
    teleport(test.world, test.player(), { x: -1.8, y: 0.5, z: 0 });
    test.step(2);
    for (let hit = 0; hit < 3; hit++) {
      test.press("interact");
      test.stepSeconds(0.5); // past invulnerableS (0.3 s) and the hit-stop
    }
    const damaged = test.events("damaged").filter((event) => event.target === dummy.id);
    assertEquals(damaged.map((event) => event.remaining), [2, 1, 0]);
    assertEquals(test.events("died").map((event) => event.entity), [dummy.id]);
    assert(simulateUntil(test, () => test.world.get(dummy.id) === undefined, 60), "despawned");
  } finally {
    await test.dispose();
  }
});

Deno.test("health-and-damage: the thorns hurt and knock the Player Character back", async () => {
  const test = await startExample(healthAndDamageExample);
  try {
    const player = test.player();
    teleport(test.world, player, { x: 1.9, y: 0.5, z: 0 });
    assert(simulateUntil(test, () => test.events("damaged").length > 0, 30), "hurt");
    const [hurt] = test.events("damaged");
    assertEquals([hurt.target, hurt.kind, hurt.remaining], [player, "thorns", 4]);
    test.stepSeconds(0.5);
    assert(test.world.get(player)!.transform!.position.x < 1.9, "pushed away from the bush");
  } finally {
    await test.dispose();
  }
});
