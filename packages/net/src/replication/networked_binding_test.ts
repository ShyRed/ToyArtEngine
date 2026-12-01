/**
 * M10 contract §12.3 in a headless World with the fake client: networked Entities are held
 * (kinematic, `netRemote`) while in a Room and untouched offline; a Snapshot spawn with a Stable
 * ID binds the Level Entity with that `uid` instead of building a copy; a missing Stable ID warns
 * TAE8115 once; leaving interest unbinds but keeps the Entity frozen; leaving the Room restores
 * the body kind; `networkedStrip` removes Components from bound remote Entities.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { captureLogs, type EntityId, type World } from "@toyart/core";
import { ownershipOf } from "./ownership_of.ts";
import { replicationOf } from "./replication_view.ts";
import {
  componentsOf,
  createReplicationTestGame,
  netTransformAt,
  spawnLocalPlayer,
  spawnNetworked,
  testSnapshot,
  testSpawn,
} from "./testing_world.ts";

function bodyKind(world: World, id: EntityId): string {
  return (componentsOf(world, id).rigidBody as { kind: string }).kind;
}

Deno.test("offline a networked Entity simulates like any other; in a Room it is held", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    spawnLocalPlayer(world);
    const crate = spawnNetworked(world, "crate-1", 3);
    simulation.step(5);
    assertEquals(componentsOf(world, crate).netRemote, undefined);
    assertEquals(bodyKind(world, crate), "dynamic");
    assertEquals(ownershipOf(world, crate), "none");

    client.enterRoom(1, 1);
    simulation.step(1);
    assertEquals(componentsOf(world, crate).netRemote, { restoreKind: "dynamic" });
    assertEquals(componentsOf(world, crate).netEntity, undefined);
    assertEquals(bodyKind(world, crate), "kinematicPosition");

    client.leaveRoomNow();
    simulation.step(1);
    assertEquals(componentsOf(world, crate).netRemote, undefined);
    assertEquals(bodyKind(world, crate), "dynamic");
  } finally {
    game.dispose();
  }
});

Deno.test("a spawn with a Stable ID binds that Entity; interpolation drives it", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    spawnLocalPlayer(world);
    const crate = spawnNetworked(world, "crate-1", 3);
    client.enterRoom(1, 1);
    const sizeBefore = world.size;
    client.deliver(
      "Snapshot",
      testSnapshot({
        full: true,
        spawns: [testSpawn({
          netId: 5,
          ownerPlayerId: 2,
          stableId: "crate-1",
          transform: netTransformAt({ x: 4, y: 0.5, z: -2 }),
        })],
      }),
    );
    client.serverNowMs = 2000;
    simulation.step(2);
    assertEquals(world.size, sizeBefore, "no Remote Copy is built");
    const bound = componentsOf(world, crate);
    assertEquals(bound.netEntity, { netId: 5, owner: 2, prefab: "" });
    assertEquals(bound.netRemote, { restoreKind: "dynamic" });
    assertEquals(bodyKind(world, crate), "kinematicPosition");
    assertEquals(ownershipOf(world, crate), "remote");
    const info = replicationOf(world)!.entities().find((entry) => entry.netId === 5)!;
    assertEquals([info.entity, info.stableId, info.remote], [crate, "crate-1", true]);
    const position = (bound.transform as { position: { x: number; z: number } }).position;
    assertAlmostEquals(position.x, 4, 1e-3);
    assertAlmostEquals(position.z, -2, 1e-3);
  } finally {
    game.dispose();
  }
});

Deno.test("leaving interest unbinds and keeps the Entity frozen; it binds again later", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    spawnLocalPlayer(world);
    const crate = spawnNetworked(world, "crate-1", 3);
    client.enterRoom(1, 1);
    const spawn = testSpawn({ netId: 5, ownerPlayerId: 2, stableId: "crate-1" });
    client.deliver("Snapshot", testSnapshot({ full: true, spawns: [spawn] }));
    simulation.step(1);
    client.deliver("Snapshot", testSnapshot({ serverTick: 2, despawns: [5] }));
    simulation.step(1);
    assert(world.get(crate) !== undefined, "the Level Entity is not despawned");
    assertEquals(componentsOf(world, crate).netEntity, undefined);
    assertEquals(componentsOf(world, crate).netRemote, { restoreKind: "dynamic" });
    assertEquals(bodyKind(world, crate), "kinematicPosition");
    assertEquals(replicationOf(world)!.remoteCount, 0);

    client.deliver("Snapshot", testSnapshot({ serverTick: 3, spawns: [spawn] }));
    simulation.step(1);
    assertEquals(componentsOf(world, crate).netEntity, { netId: 5, owner: 2, prefab: "" });
    assertEquals(componentsOf(world, crate).netRemote, { restoreKind: "dynamic" });
  } finally {
    game.dispose();
  }
});

Deno.test("a Stable ID with no Entity warns TAE8115 once and binds when the Entity appears", async () => {
  const game = await createReplicationTestGame();
  const logs = captureLogs();
  try {
    const { world, client, simulation } = game;
    spawnLocalPlayer(world);
    client.enterRoom(1, 1);
    client.deliver(
      "Snapshot",
      testSnapshot({ full: true, spawns: [testSpawn({ netId: 5, stableId: "crate-9" })] }),
    );
    simulation.step(5);
    const warnings = logs.records.filter((record) => record.code === "TAE8115");
    assertEquals(warnings.length, 1);
    const crate = spawnNetworked(world, "crate-9", 1);
    simulation.step(2);
    assertEquals(componentsOf(world, crate).netEntity, { netId: 5, owner: 2, prefab: "" });
  } finally {
    logs.dispose();
    game.dispose();
  }
});

Deno.test("networkedStrip removes Components from bound remote Entities", async () => {
  const game = await createReplicationTestGame({ replication: { networkedStrip: ["toyBadge"] } });
  try {
    const { world, client, simulation } = game;
    spawnLocalPlayer(world);
    const crate = world.spawn(
      {
        uid: { value: "crate-1" },
        transform: {},
        rigidBody: { kind: "dynamic" },
        networked: {},
        toyBadge: { label: "box", hue: 10 },
      } as never,
    ).id;
    client.enterRoom(1, 1);
    simulation.step(2);
    assertEquals(componentsOf(world, crate).toyBadge, undefined);
  } finally {
    game.dispose();
  }
});

Deno.test("in a Level the Room does not play, networked Entities simulate locally", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    spawnLocalPlayer(world);
    const held = spawnNetworked(world, "crate-1", 3);
    client.enterRoom(1, 1);
    simulation.step(1);
    assertEquals(bodyKind(world, held), "kinematicPosition");

    // A Level portal into a code Level while the Room plays level.test.
    game.level = "level.code";
    const fresh = spawnNetworked(world, "crate-2", 5);
    simulation.step(2);
    for (const crate of [held, fresh]) {
      assertEquals(componentsOf(world, crate).netRemote, undefined);
      assertEquals(bodyKind(world, crate), "dynamic");
    }

    game.level = "level.test";
    simulation.step(1);
    assertEquals(bodyKind(world, fresh), "kinematicPosition", "the Room's Level holds again");
  } finally {
    game.dispose();
  }
});
