/**
 * Tests of Meadow 1 with the Game test kit (`@toyart/engine/testing`): `createTestWorld` starts a
 * headless Game of the Project Definition (the kit, the Game Plugin and the content), offline, and
 * steps Ticks one by one, so every run is the same. Player 1 is moved with `teleport` and with the
 * `move` axis, as a Player would. The server half of the kit, `RoomFixture`, tests the Room in
 * `../Server.Tests/`.
 *
 * Meadow 1 (`content/levels/meadow-1.level.json`): the spawn at x 0, coins at x 3, 4 and 5, a
 * ladybug patrolling x 7 to 11, a gap from x 12 to 14, the checkpoint at x 16 and the portal to
 * Meadow 2 at x 40.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { teleport } from "@toyart/engine";
import { createTestWorld, type TestWorld } from "@toyart/engine/testing";
import { gameProject } from "../toyart.project.ts";
import { heldCoins } from "./ui/hud.ts";

/** Runs `body` on a fresh Test World of Meadow 1 and disposes it afterwards. */
async function onMeadow1(body: (test: TestWorld) => void | Promise<void>): Promise<void> {
  const test = await createTestWorld({ project: gameProject });
  try {
    test.step(); // the first Tick spawns the physics bodies and the kit's state
    await body(test);
  } finally {
    await test.dispose();
  }
}

/** Player 1's health. */
function playerHealth(test: TestWorld): number {
  return test.world.get(test.player())!.health!.current;
}

Deno.test("jumping on a ladybug stomps it, and it is gone a moment later", () =>
  onMeadow1((test) => {
    const ladybug = test.entity("ladybug-1");
    const below = test.world.get(ladybug)!.transform!.position;
    teleport(test.world, test.player(), { x: below.x, y: below.y + 1.6, z: 0 });
    test.stepSeconds(0.5);

    assertEquals(test.events("stomped").map((event) => event.enemy), [ladybug]);
    assertEquals(playerHealth(test), 3, "a stomp does not hurt");
    test.stepSeconds(1);
    assertThrows(() => test.entity("ladybug-1"), Error, "TAE9042");
  }));

Deno.test("running into a ladybug costs a heart; falling respawns at the checkpoint", () =>
  onMeadow1((test) => {
    teleport(test.world, test.player(), { x: 5, y: 0.5, z: 0 });
    const hitsOnPlayer = () => test.events("damaged").filter((hit) => hit.target === test.player());
    test.axis("move", 1, 0);
    for (let tick = 0; tick < 60 && hitsOnPlayer().length === 0; tick++) test.step();
    test.axis("move", 0, 0);
    assertEquals(hitsOnPlayer().map((hit) => hit.kind), ["contact"]);
    assertEquals(playerHealth(test), 2);

    teleport(test.world, test.player(), { x: 16, y: 0.5, z: 0 });
    test.stepSeconds(0.2);
    assertEquals(test.events("checkpointReached").length, 1);

    teleport(test.world, test.player(), { x: 13, y: -1, z: 0 }); // into the gap
    test.stepSeconds(2.5);
    assertEquals(test.events("respawned").length, 1);
    const position = test.world.get(test.player())!.transform!.position;
    assertAlmostEquals(position.x, 16, 0.5);
    assert(position.y > 0, "standing on the ground again");
    assertEquals(playerHealth(test), 3, "a respawn restores the hearts");
  }));

Deno.test("running over the first three coins collects them", () =>
  onMeadow1((test) => {
    teleport(test.world, test.player(), { x: 1.5, y: 0.5, z: 0 });
    test.axis("move", 1, 0);
    test.stepSeconds(0.8);
    test.axis("move", 0, 0);

    assertEquals(heldCoins(test.world), 3);
    assertEquals(test.events("itemCollected").map((event) => event.item), ["coin", "coin", "coin"]);
    assertThrows(() => test.entity("coin-1"), Error, "TAE9042");
  }));

Deno.test("the portal at the end of Meadow 1 leads to Meadow 2", () =>
  onMeadow1(async (test) => {
    teleport(test.world, test.player(), { x: 40, y: 0.6, z: 0 });
    const level = test.world.resource("level");
    for (let tick = 0; tick < 60 && level.pending === null; tick++) test.step();
    assertEquals(level.pending, "level.meadow-2");
    const ready = level.ready;
    for (let tick = 0; tick < 120 && level.pending !== null; tick++) {
      test.step();
      await Promise.resolve();
      if (level.phase === "loading") await ready;
    }
    assertEquals(level.currentId, "level.meadow-2");
  }));
