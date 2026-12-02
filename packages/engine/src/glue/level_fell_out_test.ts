/**
 * `engine.levelFellOut` (M08 §13.1): a dynamic body that falls below the Level's `killPlaneY`
 * comes back to the spawn point and stays there (its physics body is teleported, so the next
 * physics writeback does not pull it below the plane again).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, definePlugin, defineSystem, type EventTypes } from "../../mod.ts";
import { memoryContent } from "../testing/memory_content.ts";

/** A v3 Level: a ground slab at x = 0, a spawn point above it, a crate in the air beside it. */
const fallLevel = {
  type: "level",
  formatVersion: 4,
  id: "level.fall",
  name: "fall",
  settings: { perspective: "full3d", killPlaneY: -5 },
  componentVersions: {
    atSpawnPoint: 1,
    collider: 1,
    rigidBody: 1,
    spawnPoint: 1,
    transform: 1,
  },
  entities: [
    {
      id: "ground",
      transform: { position: { x: 0, y: -0.5, z: 0 } },
      collider: { shape: { kind: "box", size: { x: 6, y: 1, z: 6 } } },
    },
    { id: "spawn", transform: { position: { x: 0, y: 1, z: 0 } }, spawnPoint: {} },
    {
      id: "crate",
      transform: { position: { x: 20, y: 0, z: 0 } },
      collider: { shape: { kind: "box", size: { x: 0.5, y: 0.5, z: 0.5 } } },
      rigidBody: {},
      atSpawnPoint: {},
    },
  ],
};

Deno.test("a body below the kill plane is teleported to the spawn point and lands there", async () => {
  const falls: EventTypes["levelFellOut"][] = [];
  const recorder = definePlugin({
    name: "fallRecorder",
    systems: {
      record: defineSystem({
        phase: "postTick",
        after: ["engine.levelFellOut"],
        reads: ["levelFellOut"],
        run(_world, ctx) {
          for (const event of ctx.events.read("levelFellOut")) falls.push({ ...event });
        },
      }),
    },
  });
  const content = await memoryContent([fallLevel]);
  const game = createGame({
    headless: true,
    assets: content.assets,
    level: "level.fall",
    plugins: [recorder],
  });
  await game.start();
  try {
    const world = game.world;
    const crate = world.get(world.resource("stableIds").get("crate")!)!;
    // The spawn point placed the crate at load; put it back over the void.
    crate.transform!.position.x = 20;
    crate.transform!.position.y = 0;
    game.physics.syncNow();
    for (let tick = 0; tick < 240 && falls.length === 0; tick++) game.step(1);
    assertEquals(falls, [{ entity: crate.id, spawnPoint: "default" }]);
    game.step(60);
    assertEquals(falls.length, 1, "the body did not pull it below the plane again");
    const position = crate.transform!.position;
    assert(Math.abs(position.x) < 0.01, `x stays at the spawn point (${position.x})`);
    assert(position.y > 0 && position.y < 1.01, `it rests on the ground (${position.y})`);
  } finally {
    game.stop();
  }
});
