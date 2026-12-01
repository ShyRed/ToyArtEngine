/**
 * Remote Copies (M09 contract §10.3, §15.2 C2) in a headless World with the fake client: the
 * Prefab path, the clone of the local Player Character, the bare transform with TAE8110, the strip
 * and the kinematic capsule, Level filtering, re-materialization after a foreign despawn, despawns,
 * full Snapshots, custom `spawnRemote`, and received Component blobs.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, type EntityId, type World } from "@toyart/core";
import { replicationOf } from "./replication_state.ts";
import {
  blobBytes,
  componentsOf,
  createReplicationTestGame,
  HERO_PREFAB,
  netTransformAt,
  spawnLocalPlayer,
  TEST_LEVEL,
  testSnapshot,
  testSpawn,
  testUpdate,
} from "./testing_world.ts";

/** The materialized copy of a Net Id (asserts it exists). */
function copyOf(world: World, netId: number): EntityId {
  const info = replicationOf(world)!.entities().find((entry) => entry.netId === netId);
  assert(info !== undefined, `net id ${netId} unknown`);
  assert(info.entity !== null, `net id ${netId} not materialized`);
  return info.entity;
}

Deno.test("a reported Prefab spawns stripped with a kinematic capsule and the markers", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver(
      "Snapshot",
      testSnapshot({
        full: true,
        spawns: [testSpawn({
          netId: 9,
          ownerPlayerId: 2,
          prefab: HERO_PREFAB,
          transform: netTransformAt({ x: 4, y: 2, z: -1 }),
        })],
      }),
    );
    simulation.step(1);
    const copy = componentsOf(world, copyOf(world, 9));
    assertEquals(copy.netEntity, { netId: 9, owner: 2, prefab: HERO_PREFAB });
    assertEquals(copy.netRemote, { restoreKind: "" });
    assertEquals((copy.prefabInstance as { prefab: string }).prefab, HERO_PREFAB);
    assertEquals(copy.characterController, undefined);
    assertEquals(copy.playerInput, undefined);
    assertEquals((copy.rigidBody as { kind: string }).kind, "kinematicPosition");
    const collider = copy.collider as {
      shape: { kind: string; height: number; radius: number };
      layer: string;
    };
    assertEquals(collider.shape, { kind: "capsule", height: 1.6, radius: 0.4 });
    assertEquals(collider.layer, "player");
    assertEquals((copy.transform as { position: unknown }).position, { x: 4, y: 2, z: -1 });
    assertEquals(replicationOf(world)!.remoteCount, 1);
  } finally {
    game.dispose();
  }
});

Deno.test("without a Prefab the local Player Character is cloned (no uid, children or input)", async () => {
  const game = await createReplicationTestGame({ replication: { remoteStrip: ["toyBadge"] } });
  try {
    const { world, client, simulation } = game;
    const player = spawnLocalPlayer(world);
    world.add(world.get(player)!, "uid", { value: "local-player" });
    client.enterRoom(1, 1);
    client.deliver("Snapshot", testSnapshot({ full: true, spawns: [testSpawn({ netId: 5 })] }));
    simulation.step(1);
    const copy = componentsOf(world, copyOf(world, 5));
    assertEquals(copy.uid, undefined);
    assertEquals(copy.playerInput, undefined);
    assertEquals(copy.characterController, undefined);
    assertEquals(copy.toyBadge, undefined, "remoteStrip adds to the defaults");
    assert(copy.characterState !== undefined);
    const collider = copy.collider as { shape: { height: number; radius: number } };
    assertEquals([collider.shape.height, collider.shape.radius], [1.8, 0.35]);
    assertEquals(componentsOf(world, player).playerInput, {}, "the local one is untouched");
  } finally {
    game.dispose();
  }
});

Deno.test("no Prefab and no local Player Character: a transform-only copy and TAE8110 once", async () => {
  const game = await createReplicationTestGame();
  const logs = captureLogs();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver(
      "Snapshot",
      testSnapshot({ full: true, spawns: [testSpawn({ netId: 5 }), testSpawn({ netId: 6 })] }),
    );
    simulation.step(1);
    const copy = componentsOf(world, copyOf(world, 5));
    assertEquals(Object.keys(copy).sort(), ["id", "netEntity", "netRemote", "transform"]);
    assertEquals(logs.records.filter((record) => record.code === "TAE8110").length, 1);
  } finally {
    logs.dispose();
    game.dispose();
  }
});

Deno.test("copies of another Level stay data until the Level matches, and go when it changes", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver(
      "Snapshot",
      testSnapshot({ full: true, spawns: [testSpawn({ netId: 4, level: "level.other" })] }),
    );
    simulation.step(1);
    const view = replicationOf(world)!;
    assertEquals(view.entities()[0].entity, null);
    assertEquals(view.entities()[0].level, "level.other");
    game.level = "level.other";
    simulation.step(1);
    const copy = copyOf(world, 4);
    game.level = TEST_LEVEL;
    simulation.step(2);
    assertEquals(world.get(copy), undefined);
    assertEquals(view.entities()[0].entity, null);
    // The Owner moves to this Level: materialized again.
    client.deliver(
      "Snapshot",
      testSnapshot({ serverTimeMs: 1050, updates: [testUpdate({ netId: 4, level: TEST_LEVEL })] }),
    );
    simulation.step(1);
    copyOf(world, 4);
  } finally {
    game.dispose();
  }
});

Deno.test("a copy despawned by something else is re-materialized at the next Tick", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver(
      "Snapshot",
      testSnapshot({ full: true, spawns: [testSpawn({ netId: 3, prefab: HERO_PREFAB })] }),
    );
    simulation.step(1);
    const first = copyOf(world, 3);
    world.despawn(world.get(first)!); // a Level reload, outside phases
    simulation.step(2);
    const second = copyOf(world, 3);
    assert(second !== first);
    assertEquals(componentsOf(world, second).netEntity, {
      netId: 3,
      owner: 2,
      prefab: HERO_PREFAB,
    });
  } finally {
    game.dispose();
  }
});

Deno.test("despawns and full Snapshots remove copies", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver(
      "Snapshot",
      testSnapshot({
        full: true,
        spawns: [testSpawn({ netId: 3 }), testSpawn({ netId: 4 }), testSpawn({ netId: 5 })],
      }),
    );
    simulation.step(1);
    const three = copyOf(world, 3);
    const four = copyOf(world, 4);
    client.deliver("Snapshot", testSnapshot({ serverTimeMs: 1050, despawns: [3] }));
    client.deliver(
      "Snapshot",
      testSnapshot({ serverTimeMs: 1100, full: true, spawns: [testSpawn({ netId: 5 })] }),
    );
    simulation.step(1);
    assertEquals(world.get(three), undefined);
    assertEquals(world.get(four), undefined);
    assertEquals(replicationOf(world)!.entities().map((entry) => entry.netId), [5]);
  } finally {
    game.dispose();
  }
});

Deno.test("the own Player Character record in a Snapshot is never copied", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 7);
    client.deliver("Snapshot", testSnapshot({ full: true, spawns: [testSpawn({ netId: 7 })] }));
    simulation.step(1);
    assertEquals(replicationOf(world)!.remoteCount, 0);
  } finally {
    game.dispose();
  }
});

Deno.test("a custom spawnRemote gets only the markers, from the next Tick", async () => {
  const spawned: number[] = [];
  const game = await createReplicationTestGame({
    replication: {
      spawnRemote: (world, spawn) => {
        spawned.push(spawn.netId);
        return world.spawn(
          {
            transform: { position: spawn.position },
            playerInput: {},
          } as never,
        ).id;
      },
    },
  });
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver("Snapshot", testSnapshot({ full: true, spawns: [testSpawn({ netId: 8 })] }));
    simulation.step(2);
    assertEquals(spawned, [8]);
    const copy = componentsOf(world, copyOf(world, 8));
    assertEquals(copy.netEntity, { netId: 8, owner: 2, prefab: "" });
    assertEquals(copy.netRemote, { restoreKind: "" });
    assertEquals(copy.playerInput, {}, "custom copies are not stripped");
  } finally {
    game.dispose();
  }
});

Deno.test("received blobs are written to the copy and kept for re-materialization", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    const friend = world.spawn({ uid: { value: "friend-1" }, transform: {} });
    client.enterRoom(1, 1);
    const badge = client.declareName("toyBadge");
    client.deliver(
      "Snapshot",
      testSnapshot({
        full: true,
        spawns: [testSpawn({
          netId: 6,
          components: [{
            componentId: badge,
            data: blobBytes({ label: "red", hue: 10, friend: "friend-1" }),
          }],
        })],
      }),
    );
    simulation.step(1);
    assertEquals(componentsOf(world, copyOf(world, 6)).toyBadge, {
      label: "red",
      hue: 10,
      friend: friend.id,
    });
    client.deliver(
      "Snapshot",
      testSnapshot({
        serverTimeMs: 1050,
        updates: [testUpdate({
          netId: 6,
          components: [{ componentId: badge, data: blobBytes({ label: "blue", friend: "gone" }) }],
        })],
      }),
    );
    simulation.step(1);
    const copy = copyOf(world, 6);
    assertEquals(componentsOf(world, copy).toyBadge, { label: "blue", hue: 0, friend: null });
    world.despawn(world.get(copy)!);
    simulation.step(2);
    assertEquals(
      (componentsOf(world, copyOf(world, 6)).toyBadge as { label: string }).label,
      "blue",
    );
    client.deliver(
      "Snapshot",
      testSnapshot({
        serverTimeMs: 1100,
        updates: [testUpdate({ netId: 6, removedComponents: [badge] })],
      }),
    );
    simulation.step(1);
    assertEquals(componentsOf(world, copyOf(world, 6)).toyBadge, undefined);
  } finally {
    game.dispose();
  }
});

Deno.test("leaving the Room despawns every copy", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver("Snapshot", testSnapshot({ full: true, spawns: [testSpawn({ netId: 2 })] }));
    simulation.step(1);
    const copy = copyOf(world, 2);
    client.leaveRoomNow();
    simulation.step(1);
    assertEquals(world.get(copy), undefined);
    assertEquals(replicationOf(world)!.remoteCount, 0);
  } finally {
    game.dispose();
  }
});
