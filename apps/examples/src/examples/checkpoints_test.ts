/**
 * Example "checkpoints" headless: touching a flag records it; the jam kills the Character, and the
 * kit's respawn brings it back at that flag with its health restored.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { teleport } from "@toyart/engine";
import { named, simulateUntil, startExample } from "../example_test_world.ts";
import { checkpointsExample } from "./checkpoints.ts";

Deno.test("checkpoints: the jam respawns the Character at the last flag", async () => {
  const test = await startExample(checkpointsExample);
  try {
    const player = test.player();
    const flag = named(test, "checkpointA");
    teleport(test.world, player, { x: -4, y: 0.6, z: 0 });
    assert(simulateUntil(test, () => test.events("checkpointReached").length > 0, 30));
    assertEquals(test.world.get(player)!.respawner!.checkpoint, flag.id);

    teleport(test.world, player, { x: 0.5, y: -1.4, z: 0 });
    assert(simulateUntil(test, () => test.events("respawned").length > 0, 180), "respawned");
    assertEquals(test.events("died").map((event) => event.kind), ["jam"]);
    assertEquals(test.events("respawned")[0].checkpoint, flag.id);
    const position = test.world.get(player)!.transform!.position;
    assertAlmostEquals(position.x, -4, 0.3);
    assertEquals(test.world.get(player)!.health!.current, 1, "health restored");
  } finally {
    await test.dispose();
  }
});
