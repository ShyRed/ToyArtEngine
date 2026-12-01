/**
 * M10 contract §6, §12.3 review cases in a headless World with the fake client: several ownership
 * changes applied in one `net.receive` (structural changes wait for the phase-end flush) leave the
 * body kind and `netRemote` of the last one, and ownership arriving with a velocity clears
 * `startAsleep` so the rebuilt physics body keeps moving.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { EntityId, World } from "@toyart/core";
import type { EntityState, OwnershipChanged } from "../generated/protocol.g.ts";
import { ownershipOf } from "./ownership_of.ts";
import {
  componentsOf,
  createReplicationTestGame,
  netTransformAt,
  spawnLocalPlayer,
  spawnNetworked,
  testSnapshot,
  testSpawn,
} from "./testing_world.ts";

const ME = 1;

function stateAt(x: number, velocityX = 0): EntityState {
  return {
    transform: netTransformAt({ x, y: 0.5, z: 1 }),
    velocity: { x: velocityX, y: 0, z: 0 },
    components: [],
  };
}

function granted(netId: number, entityState = stateAt(3)): OwnershipChanged {
  return {
    requestId: 0,
    ownerPlayerId: ME,
    granted: true,
    reason: "delegated",
    code: "",
    state: entityState,
    netId,
  };
}

function revoked(netId: number): OwnershipChanged {
  return { ...granted(netId), ownerPlayerId: 4, granted: false, reason: "revoked", state: null };
}

function body(world: World, id: EntityId) {
  return componentsOf(world, id).rigidBody as { kind: string; startAsleep: boolean };
}

/** A Room with crate-1 bound remote as Net Id 5 (Owner 2). */
async function boundCrate(startAsleep = false) {
  const game = await createReplicationTestGame();
  const { world, client, simulation } = game;
  spawnLocalPlayer(world);
  const crate = spawnNetworked(world, "crate-1", 3);
  body(world, crate).startAsleep = startAsleep;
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

Deno.test("a grant then a revoke in one Tick leave the Entity remote and kinematic", async () => {
  const { game, world, client, simulation, crate } = await boundCrate();
  try {
    client.deliver("OwnershipChanged", granted(5));
    client.deliver("OwnershipChanged", revoked(5));
    simulation.step(1);
    assertEquals(ownershipOf(world, crate), "remote");
    assertEquals(componentsOf(world, crate).netRemote, { restoreKind: "dynamic" });
    assertEquals(body(world, crate).kind, "kinematicPosition");

    client.deliver("OwnershipChanged", granted(5));
    simulation.step(1);
    assertEquals(ownershipOf(world, crate), "local");
    assertEquals(body(world, crate).kind, "dynamic", "the kind comes back when owned again");
  } finally {
    game.dispose();
  }
});

Deno.test("a revoke then a grant in one Tick leave the Entity local and dynamic", async () => {
  const { game, world, client, simulation, crate } = await boundCrate();
  try {
    client.deliver("OwnershipChanged", granted(5));
    simulation.step(1);
    client.deliver("OwnershipChanged", revoked(5));
    client.deliver("OwnershipChanged", granted(5));
    simulation.step(1);
    assertEquals(ownershipOf(world, crate), "local");
    assertEquals(componentsOf(world, crate).netRemote, undefined);
    assertEquals(body(world, crate).kind, "dynamic");
  } finally {
    game.dispose();
  }
});

Deno.test("ownership arriving with a velocity clears startAsleep; at rest it stays", async () => {
  const moving = await boundCrate(true);
  try {
    moving.client.deliver("OwnershipChanged", granted(5, stateAt(6, 1500)));
    moving.simulation.step(1);
    assertEquals(body(moving.world, moving.crate).kind, "dynamic");
    assertEquals(body(moving.world, moving.crate).startAsleep, false);
  } finally {
    moving.game.dispose();
  }
  const resting = await boundCrate(true);
  try {
    resting.client.deliver("OwnershipChanged", granted(5, stateAt(6)));
    resting.simulation.step(1);
    assertEquals(body(resting.world, resting.crate).startAsleep, true);
  } finally {
    resting.game.dispose();
  }
});
