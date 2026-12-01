/**
 * Remote Copies and the editor (M09 contract §10.3): a World edited in place (no Level) loses its
 * copies when Edit Mode begins, a Test Run never dumps them, and after the Test Run exactly one
 * copy per remote record is materialized again.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs, type World } from "@toyart/core";
import { createReplicationPlugin, quantizeRotation } from "@toyart/net";
import { FakeRealtimeClient } from "../../../net/src/replication/testing_fake_client.ts";
import { headlessGame, testHost } from "../editor_test_support.ts";
import { createEditorSession } from "./editor_session.ts";

function copies(world: World): number {
  return world.entities.filter((entity) =>
    (entity as { readonly netRemote?: unknown }).netRemote !== undefined
  ).length;
}

Deno.test("Edit Mode and a Test Run keep exactly one Remote Copy per remote record", async () => {
  const client = new FakeRealtimeClient();
  const game = await headlessGame([
    createReplicationPlugin({
      client,
      replicate: [],
      findPlayerCharacter: () => null,
      currentLevel: () => "",
    }),
  ]);
  const logs = captureLogs();
  const identity = quantizeRotation({ x: 0, y: 0, z: 0, w: 1 });
  try {
    const world = game.world;
    client.enterRoom(1, 1);
    client.deliver("Snapshot", {
      serverTick: 1,
      serverTimeMs: 1000,
      full: true,
      players: 2,
      componentNames: [],
      spawns: [{
        netId: 3,
        ownerPlayerId: 2,
        prefab: "",
        level: "",
        transform: { chunkX: 0, chunkZ: 0, x: 0, y: 0, z: 0, rotation: identity },
        velocity: { x: 0, y: 0, z: 0 },
        components: [],
        stableId: "",
      }],
      updates: [],
      despawns: [],
    });
    game.advance(0.05);
    assertEquals(copies(world), 1, "materialized");

    const session = createEditorSession(testHost(game));
    await session.enter();
    assertEquals(copies(world), 0, "the Edit State holds no copy");

    session.testRun.start();
    game.advance(0.05);
    assertEquals(copies(world), 1, "the Test Run materializes it again");
    session.testRun.stop();
    assertEquals(copies(world), 0, "the restored Edit State holds no copy");
    game.step(1);
    assertEquals(copies(world), 1, "exactly one copy, no restored orphan");
    session.dispose();
  } finally {
    logs.dispose();
    game.stop();
  }
});
