/**
 * M20 contract §11.5: guest seats in replication. A seated Local Player's Character gets
 * `netEntity { netId: playerNetId, owner: playerId }`, is placed at the seat's spawn and travels
 * in its own Player's OwnedUpdate; a Level change drops it; an Entity granted to a guest seat is
 * owned locally and sent with that seat's update.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { EntityId, World } from "@toyart/core";
import { dequantizePosition } from "./quantize.ts";
import {
  componentsOf,
  createReplicationTestGame,
  netTransformAt,
  spawnLocalPlayer,
  spawnNetworked,
  TEST_LEVEL,
  testSnapshot,
  testSpawn,
} from "./testing_world.ts";

const ME = 3;
const MY_NET_ID = 7;
const GUEST = 5;
const GUEST_NET_ID = 9;

/** A second Character without `playerInput` (the engine marks it with its slot). */
function spawnGuestCharacter(world: World, x: number): EntityId {
  return world.spawn(
    {
      transform: { position: { x, y: 1, z: 0 } },
      characterController: { height: 1.8, radius: 0.35, layer: "player" },
      characterState: {},
    } as never,
  ).id;
}

async function coopGame() {
  const characters = new Map<number, EntityId>();
  const game = await createReplicationTestGame({
    replication: { findLocalPlayerCharacter: (_world, slot) => characters.get(slot) ?? null },
  });
  const player = spawnLocalPlayer(game.world, 1);
  const guest = spawnGuestCharacter(game.world, 2);
  characters.set(1, guest);
  game.client.enterRoom(ME, MY_NET_ID);
  return { game, player, guest };
}

Deno.test("a guest seat's Character is marked and sent in its own OwnedUpdate", async () => {
  const { game, guest } = await coopGame();
  try {
    const { client, world } = game;
    const seat = await client.seatLocalPlayer(1, GUEST, GUEST_NET_ID);
    assertEquals(seat, { slot: 1, playerId: GUEST, playerNetId: GUEST_NET_ID, spawn: null });
    assertEquals(client.sentOf("AddLocalPlayer")[0].slot, 1);
    game.simulation.step(3);
    assertEquals(componentsOf(world, guest).netEntity, {
      netId: GUEST_NET_ID,
      owner: GUEST,
      prefab: "",
    });
    const updates = client.ownedUpdates();
    assertEquals(updates.map((update) => update.playerId), [ME, GUEST]);
    assertEquals(updates[0].entities.map((entity) => entity.netId), [MY_NET_ID]);
    assertEquals(updates[1].entities.map((entity) => entity.netId), [GUEST_NET_ID]);
    assertEquals(updates[1].entities[0].level, TEST_LEVEL, "the first update names the Level");
    assertEquals(client.ownerOf(GUEST_NET_ID), GUEST);
    assert(client.ownsNetId(GUEST_NET_ID));
  } finally {
    game.dispose();
  }
});

Deno.test("the seat's spawn places the guest Character once", async () => {
  const { game, guest } = await coopGame();
  try {
    await game.client.seatLocalPlayer(1, GUEST, GUEST_NET_ID, netTransformAt({ x: 6, y: 1, z: 2 }));
    game.simulation.step(3);
    const update = game.client.ownedUpdates().find((sent) => sent.playerId === GUEST)!;
    const position = dequantizePosition(update.entities[0].transform, 64, { x: 0, y: 0, z: 0 });
    assertEquals(position, { x: 6, y: 1, z: 2 });
    assertEquals(update.entities[0].teleport, false, "the server placed it: no teleport hint");
    const transform = game.world.get(guest)!.transform!;
    transform.position.x = 7;
    game.simulation.step(3);
    assertEquals(game.world.get(guest)!.transform!.position.x, 7, "applied only once");
  } finally {
    game.dispose();
  }
});

Deno.test("a Level change drops the guest seat's record and netEntity", async () => {
  const { game, guest } = await coopGame();
  try {
    const { client, world } = game;
    await client.seatLocalPlayer(1, GUEST, GUEST_NET_ID);
    game.simulation.step(3);
    client.deliver("LevelChange", {
      changeId: 1,
      level: "level.next",
      reason: "change",
      readyTimeoutMs: 30_000,
    });
    game.simulation.step(1);
    assertEquals(client.localPlayers.seats.size, 0);
    assertEquals(componentsOf(world, guest).netEntity, undefined);
    assertEquals(client.ownsNetId(GUEST_NET_ID), false);
  } finally {
    game.dispose();
  }
});

Deno.test("an Entity granted to a guest seat is sent with that seat's update", async () => {
  const { game } = await coopGame();
  try {
    const { client, world } = game;
    const crate = spawnNetworked(world, "crate-1", 3);
    await client.seatLocalPlayer(1, GUEST, GUEST_NET_ID);
    client.deliver(
      "Snapshot",
      testSnapshot({
        full: true,
        spawns: [testSpawn({ netId: 20, ownerPlayerId: 2, stableId: "crate-1" })],
      }),
    );
    game.simulation.step(1);
    client.deliver("OwnershipChanged", {
      requestId: 0,
      netId: 20,
      ownerPlayerId: GUEST,
      granted: true,
      reason: "requested",
      code: "",
      state: {
        transform: netTransformAt({ x: 3, y: 0.5, z: 0 }),
        velocity: { x: 0, y: 0, z: 0 },
        components: [],
      },
    });
    client.sent.length = 0;
    game.simulation.step(3);
    assertEquals((componentsOf(world, crate).netEntity as { owner: number }).owner, GUEST);
    const guestUpdate = client.ownedUpdates().find((update) => update.playerId === GUEST)!;
    assertEquals(guestUpdate.entities.map((entity) => entity.netId), [GUEST_NET_ID, 20]);
    assertEquals(client.ownerOf(20), GUEST);
  } finally {
    game.dispose();
  }
});

Deno.test("a removed guest seat's owned Entity is held remote and never sent for its Player id", async () => {
  const { game } = await coopGame();
  try {
    const { client, world } = game;
    const crate = spawnNetworked(world, "crate-1", 3);
    await client.seatLocalPlayer(1, GUEST, GUEST_NET_ID);
    client.deliver(
      "Snapshot",
      testSnapshot({
        full: true,
        spawns: [testSpawn({ netId: 20, ownerPlayerId: 2, stableId: "crate-1" })],
      }),
    );
    game.simulation.step(1);
    client.deliver("OwnershipChanged", {
      requestId: 0,
      netId: 20,
      ownerPlayerId: GUEST,
      granted: true,
      reason: "requested",
      code: "",
      state: {
        transform: netTransformAt({ x: 3, y: 0.5, z: 0 }),
        velocity: { x: 0, y: 0, z: 0 },
        components: [],
      },
    });
    game.simulation.step(3);
    assert(client.ownsNetId(20));

    client.localPlayers.remove(1);
    client.sent.length = 0;
    game.simulation.step(5);

    const updates = client.ownedUpdates();
    assert(updates.length > 0, "the primary Player still sends");
    assertEquals(updates.filter((update) => update.playerId === GUEST), []);
    assertEquals(updates.flatMap((update) => update.entities.map((entity) => entity.netId)), [
      MY_NET_ID,
    ]);
    assertEquals(client.ownsNetId(20), false);
    assertEquals(client.ownerOf(20), null);
    const components = componentsOf(world, crate);
    assertEquals((components.netEntity as { owner: number }).owner, 0);
    assert(components.netRemote !== undefined, "held as a remote copy");
  } finally {
    game.dispose();
  }
});
