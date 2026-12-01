/**
 * Remote Copies and the editor (M09 contract §10.3): a World edited in place (no Level) loses its
 * copies when Edit Mode begins, a Test Run never dumps them, and after the Test Run exactly one
 * copy per remote record is materialized again.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, type EntityId, type World } from "@toyart/core";
import { createReplicationPlugin, quantizeRotation } from "@toyart/net";
import {
  FAKE_ROOM_INFO,
  FakeRealtimeClient,
} from "../../../net/src/replication/testing_fake_client.ts";
import { headlessGame, testHost } from "../editor_test_support.ts";
import { createEditorSession } from "./editor_session.ts";

function copies(world: World): number {
  return world.entities.filter((entity) =>
    (entity as { readonly netRemote?: unknown }).netRemote !== undefined
  ).length;
}

function componentsOf(world: World, id: EntityId): Record<string, unknown> {
  return world.get(id) as unknown as Record<string, unknown>;
}

function bodyKind(world: World, id: EntityId): string {
  return (componentsOf(world, id).rigidBody as { kind: string }).kind;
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

Deno.test("a bound networked Level Entity stays in the Edit State and binds again in a Test Run", async () => {
  const client = new FakeRealtimeClient();
  const game = await headlessGame([
    createReplicationPlugin({
      client,
      replicate: [],
      findPlayerCharacter: () => null,
      currentLevel: () => FAKE_ROOM_INFO.level,
    }),
  ]);
  const logs = captureLogs();
  const identity = quantizeRotation({ x: 0, y: 0, z: 0, w: 1 });
  try {
    const world = game.world;
    const crate = world.spawn({
      uid: { value: "crate-1" },
      transform: { position: { x: 3, y: 0.5, z: 0 } },
      rigidBody: { kind: "dynamic" },
      networked: { transferable: true },
    } as never).id;
    client.enterRoom(1, 1);
    client.deliver("Snapshot", {
      serverTick: 1,
      serverTimeMs: 1000,
      full: true,
      players: 2,
      componentNames: [],
      spawns: [{
        netId: 5,
        ownerPlayerId: 2,
        prefab: "",
        level: FAKE_ROOM_INFO.level,
        transform: { chunkX: 0, chunkZ: 0, x: 3, y: 0.5, z: 0, rotation: identity },
        velocity: { x: 0, y: 0, z: 0 },
        components: [],
        stableId: "crate-1",
      }],
      updates: [],
      despawns: [],
    });
    game.advance(0.05);
    assertEquals(componentsOf(world, crate).netEntity, { netId: 5, owner: 2, prefab: "" });
    assertEquals(bodyKind(world, crate), "kinematicPosition");

    const session = createEditorSession(testHost(game));
    await session.enter();
    assert(world.get(crate) !== undefined, "Edit Mode keeps the networked Level Entity");
    assertEquals(componentsOf(world, crate).netRemote, undefined);
    assertEquals(componentsOf(world, crate).netEntity, undefined);
    assertEquals(bodyKind(world, crate), "dynamic", "the Edit State holds the authored kind");

    session.testRun.start();
    game.advance(0.05);
    assertEquals(componentsOf(world, crate).netEntity, { netId: 5, owner: 2, prefab: "" });
    assertEquals(componentsOf(world, crate).netRemote, { restoreKind: "dynamic" });
    assertEquals(bodyKind(world, crate), "kinematicPosition", "bound again in the Test Run");
    session.testRun.stop();
    const restored = world.resource("stableIds").get("crate-1");
    assert(restored !== undefined, "the restored Edit State keeps it");
    assertEquals(componentsOf(world, restored).netRemote, undefined);
    assertEquals(componentsOf(world, restored).netEntity, undefined);
    assertEquals(bodyKind(world, restored), "dynamic");

    session.testRun.start();
    game.advance(0.05);
    const again = world.resource("stableIds").get("crate-1")!;
    assertEquals(componentsOf(world, again).netEntity, { netId: 5, owner: 2, prefab: "" });
    assertEquals(bodyKind(world, again), "kinematicPosition", "a second Test Run binds it too");
    session.testRun.stop();
    session.dispose();
  } finally {
    logs.dispose();
    game.stop();
  }
});
