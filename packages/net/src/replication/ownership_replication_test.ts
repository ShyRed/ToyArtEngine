/**
 * M10 contract §6, §12.3 in a headless World with the fake client: ownership arriving (an
 * `OwnershipChanged` naming this Player, a grant before the spawn, a spawn owned by this Player)
 * makes the bound Entity local again at the server's state with its velocity, and the next
 * OwnedUpdate carries it with the teleport hint; ownership leaving (`EntityUpdate.owner`,
 * `revoked`) makes it remote and kinematic; many owned Entities share OwnedUpdates of at most 32.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import type { EntityId, World } from "@toyart/core";
import type { EntityState, OwnershipChanged } from "../generated/protocol.g.ts";
import { ownershipOf } from "./ownership_of.ts";
import { MAX_OWNED_PER_UPDATE } from "./owned_updates.ts";
import { replicationOf } from "./replication_view.ts";
import type { FakeRealtimeClient } from "./testing_fake_client.ts";
import {
  componentsOf,
  createReplicationTestGame,
  netTransformAt,
  spawnLocalPlayer,
  spawnNetworked,
  testSnapshot,
  testSpawn,
  testUpdate,
} from "./testing_world.ts";

const ME = 1;

function stateAt(x: number, velocityX = 0): EntityState {
  return {
    transform: netTransformAt({ x, y: 0.5, z: 1 }),
    velocity: { x: velocityX, y: 0, z: 0 },
    components: [],
  };
}

function changed(fields: Partial<OwnershipChanged> & { netId: number }): OwnershipChanged {
  return {
    requestId: 0,
    ownerPlayerId: ME,
    granted: true,
    reason: "delegated",
    code: "",
    state: null,
    ...fields,
  };
}

function body(world: World, id: EntityId) {
  return componentsOf(world, id).rigidBody as {
    kind: string;
    velocity: { x: number; y: number; z: number };
  };
}

function positionX(world: World, id: EntityId): number {
  return (componentsOf(world, id).transform as { position: { x: number } }).position.x;
}

/** A Room with the local Player Character and crate-1 bound remote as Net Id 5 (Owner 2). */
async function boundCrate() {
  const game = await createReplicationTestGame();
  const { world, client, simulation } = game;
  spawnLocalPlayer(world);
  const crate = spawnNetworked(world, "crate-1", 3);
  client.enterRoom(ME, 1);
  client.deliver(
    "Snapshot",
    testSnapshot({
      full: true,
      spawns: [testSpawn({ netId: 5, ownerPlayerId: 2, stableId: "crate-1" })],
    }),
  );
  simulation.step(1);
  return { game, world, client, simulation, crate };
}

/** The Net Ids of each OwnedUpdate sent so far, with their teleport flags. */
function sentEntities(client: FakeRealtimeClient) {
  return client.ownedUpdates().map((update) =>
    update.entities.map((entity) => [entity.netId, entity.teleport] as const)
  );
}

Deno.test("ownership arrives: local again at the server's state, sent with the teleport hint", async () => {
  const { game, world, client, simulation, crate } = await boundCrate();
  try {
    client.deliver(
      "OwnershipChanged",
      changed({ netId: 5, state: stateAt(6, 1500) }),
    );
    simulation.step(1);
    assertEquals(componentsOf(world, crate).netRemote, undefined);
    assertEquals(componentsOf(world, crate).netEntity, { netId: 5, owner: ME, prefab: "" });
    assertEquals(body(world, crate).kind, "dynamic");
    assertAlmostEquals(body(world, crate).velocity.x, 1.5, 1e-6);
    assertAlmostEquals(positionX(world, crate), 6, 1e-3);
    assertEquals(ownershipOf(world, crate), "local");
    assertEquals(replicationOf(world)!.ownedNetIds, [1, 5]);
    assertEquals(replicationOf(world)!.remoteCount, 0);

    client.sent.length = 0;
    simulation.step(6);
    assertEquals(sentEntities(client), [[[1, false], [5, true]], [[1, false], [5, false]]]);
  } finally {
    game.dispose();
  }
});

Deno.test("ownership leaves through EntityUpdate.owner or revoked: remote and kinematic", async () => {
  const { game, world, client, simulation, crate } = await boundCrate();
  try {
    client.deliver("OwnershipChanged", changed({ netId: 5, state: stateAt(3) }));
    simulation.step(1);
    client.deliver(
      "Snapshot",
      testSnapshot({ serverTick: 2, updates: [testUpdate({ netId: 5, owner: 3 })] }),
    );
    simulation.step(1);
    assertEquals(componentsOf(world, crate).netRemote, { restoreKind: "dynamic" });
    assertEquals(componentsOf(world, crate).netEntity, { netId: 5, owner: 3, prefab: "" });
    assertEquals(body(world, crate).kind, "kinematicPosition");
    assertEquals(replicationOf(world)!.ownedNetIds, [1]);
    client.sent.length = 0;
    simulation.step(3);
    assertEquals(sentEntities(client), [[[1, false]]]);

    // Back to this client, then revoked by a request of Player 4.
    client.deliver("OwnershipChanged", changed({ netId: 5, state: stateAt(3) }));
    simulation.step(1);
    assertEquals(ownershipOf(world, crate), "local");
    client.deliver(
      "OwnershipChanged",
      changed({ netId: 5, ownerPlayerId: 4, granted: false, reason: "revoked" }),
    );
    simulation.step(1);
    assertEquals(ownershipOf(world, crate), "remote");
    assertEquals(componentsOf(world, crate).netEntity, { netId: 5, owner: 4, prefab: "" });
  } finally {
    game.dispose();
  }
});

Deno.test("a grant before the spawn, and a spawn owned by this Player, both bind as owned", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    spawnLocalPlayer(world);
    const a = spawnNetworked(world, "crate-a", 1);
    const b = spawnNetworked(world, "crate-b", 2);
    client.enterRoom(ME, 1);
    simulation.step(1);
    client.deliver("OwnershipChanged", changed({ netId: 7, state: stateAt(8) }));
    client.deliver(
      "Snapshot",
      testSnapshot({
        full: true,
        spawns: [
          testSpawn({ netId: 7, ownerPlayerId: 0, stableId: "crate-a" }),
          testSpawn({
            netId: 8,
            ownerPlayerId: ME,
            stableId: "crate-b",
            transform: netTransformAt({ x: 9, y: 0.5, z: 0 }),
          }),
        ],
      }),
    );
    simulation.step(1);
    assertEquals([ownershipOf(world, a), ownershipOf(world, b)], ["local", "local"]);
    assertAlmostEquals(positionX(world, a), 8, 1e-3);
    assertAlmostEquals(positionX(world, b), 9, 1e-3);
    assertEquals(body(world, a).kind, "dynamic");
    assertEquals(replicationOf(world)!.ownedNetIds, [1, 7, 8]);
  } finally {
    game.dispose();
  }
});

Deno.test("more than 32 owned Entities are sent in turn across OwnedUpdates", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    spawnLocalPlayer(world);
    const count = 40;
    for (let i = 0; i < count; i++) spawnNetworked(world, `crate-${i}`, i);
    client.enterRoom(ME, 1);
    client.deliver(
      "Snapshot",
      testSnapshot({
        full: true,
        spawns: Array.from(
          { length: count },
          (_, i) => testSpawn({ netId: 100 + i, ownerPlayerId: ME, stableId: `crate-${i}` }),
        ),
      }),
    );
    simulation.step(1);
    client.sent.length = 0;
    simulation.step(6);
    const [first, second] = client.ownedUpdates();
    assertEquals(first.entities.length, MAX_OWNED_PER_UPDATE);
    assertEquals(first.entities[0].netId, 1, "the Player Character goes first");
    const covered = new Set([...first.entities, ...second.entities].map((entity) => entity.netId));
    assertEquals(covered.size, count + 1, "every owned Entity went out within two sends");
  } finally {
    game.dispose();
  }
});

Deno.test("a despawn of an owned networked Entity drops it; it is held again", async () => {
  const { game, world, client, simulation, crate } = await boundCrate();
  try {
    client.deliver("OwnershipChanged", changed({ netId: 5, state: stateAt(3) }));
    simulation.step(1);
    client.deliver("Snapshot", testSnapshot({ serverTick: 2, despawns: [5] }));
    simulation.step(2);
    assertEquals(replicationOf(world)!.ownedNetIds, [1]);
    assertEquals(componentsOf(world, crate).netEntity, undefined);
    assertEquals(componentsOf(world, crate).netRemote, { restoreKind: "dynamic" });
  } finally {
    game.dispose();
  }
});
