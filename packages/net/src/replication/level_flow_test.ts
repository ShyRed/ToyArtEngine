/**
 * M10 contract §5.4, §11.2, §12.3 in a headless World with the fake client: `RoomJoined.spawn`
 * teleports the Player Character before its first OwnedUpdate (which carries no teleport hint);
 * no OwnedUpdate leaves between `LevelChange` and `LevelStart`; `LevelStart.spawn` teleports the
 * Player Character and sends resume; a join during a Level change waits for `LevelStart`.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import type { EntityId, World } from "@toyart/core";
import { dequantizePosition } from "./quantize.ts";
import { FAKE_ROOM_INFO } from "./testing_fake_client.ts";
import {
  componentsOf,
  createReplicationTestGame,
  netTransformAt,
  spawnLocalPlayer,
  TEST_LEVEL,
} from "./testing_world.ts";

function positionOf(world: World, id: EntityId) {
  return (componentsOf(world, id).transform as { position: { x: number; z: number } }).position;
}

Deno.test("RoomJoined.spawn teleports the Player Character before its first update", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    const player = spawnLocalPlayer(world, 0);
    client.enterRoom(1, 7, FAKE_ROOM_INFO, {
      spawn: netTransformAt({ x: 20, y: 1, z: 4 }),
    });
    simulation.step(3);
    assertAlmostEquals(positionOf(world, player).x, 20, 1e-3);
    const [first] = client.ownedUpdates();
    const sent = dequantizePosition(first.entities[0].transform, 64, { x: 0, y: 0, z: 0 });
    assertAlmostEquals(sent.x, 20, 1e-3);
    assertAlmostEquals(sent.z, 4, 1e-3);
    assertEquals(first.entities[0].teleport, false);
  } finally {
    game.dispose();
  }
});

Deno.test("no owned update between LevelChange and LevelStart; LevelStart.spawn places", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    const player = spawnLocalPlayer(world, 0);
    client.enterRoom(1, 7);
    simulation.step(6);
    const before = client.ownedUpdates().length;
    client.deliver("LevelChange", {
      changeId: 1,
      level: "level.next",
      reason: "change",
      readyTimeoutMs: 30_000,
    });
    simulation.step(12);
    assertEquals(client.ownedUpdates().length, before);
    assertEquals(client.levelFlow.phase, "loading");

    game.level = "level.next";
    client.sendLevelReady(1, "level.next");
    assertEquals(client.sentOf("LevelReady"), [{ changeId: 1, level: "level.next" }]);
    client.deliver("LevelStart", {
      changeId: 1,
      level: "level.next",
      worldId: "level.next",
      spawn: netTransformAt({ x: -30, y: 1, z: 2 }),
      serverTick: 50,
    });
    simulation.step(3);
    assertAlmostEquals(positionOf(world, player).x, -30, 1e-3);
    const updates = client.ownedUpdates();
    assertEquals(updates.length, before + 1);
    const resumed = updates[updates.length - 1].entities[0];
    assertEquals(
      resumed.level,
      "level.next",
      "the first update after LevelStart resends the Level",
    );
    assertEquals(resumed.teleport, false);
    assertEquals(client.room!.worldId, "level.next");
  } finally {
    game.dispose();
  }
});

Deno.test("a join during a Level change sends nothing until LevelStart", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    spawnLocalPlayer(world, 0);
    client.enterRoom(1, 7, { ...FAKE_ROOM_INFO, level: TEST_LEVEL }, {
      levelChangeId: 3,
    });
    simulation.step(9);
    assertEquals(client.ownedUpdates().length, 0);
    assertEquals(client.levelFlow, { phase: "loading", changeId: 3, level: TEST_LEVEL });
    client.deliver("LevelStart", {
      changeId: 3,
      level: TEST_LEVEL,
      worldId: TEST_LEVEL,
      spawn: null,
      serverTick: 9,
    });
    simulation.step(3);
    assertEquals(client.ownedUpdates().length, 1);
  } finally {
    game.dispose();
  }
});
