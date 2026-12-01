/**
 * M10 delegation and Ownership Transfer end to end (contract §6, §12.3): two headless Games with
 * the `net` Plugin over real clients of the fake server share a Room with a networked crate. The
 * server delegates it to the lower-RTT Player, whose moves the other sees; a request by the other
 * Player moves ownership (the first Owner gets `revoked` and holds a kinematic copy).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { EntityId, World } from "@toyart/core";
import { createFakeRealtimeRig } from "../testing/fake_realtime_rig.ts";
import { ownershipOf } from "./ownership_of.ts";
import {
  componentsOf,
  createReplicationTestGameWith,
  netTransformAt,
  type ReplicationTestGame,
  spawnLocalPlayer,
  spawnNetworked,
  TEST_LEVEL,
} from "./testing_world.ts";
import type { RealtimeClient } from "../realtime/realtime_types.ts";

type Game = ReplicationTestGame<RealtimeClient>;

/** Runs `frames` 60 Hz Frames on both Games with a 20 Hz server Tick every third Frame. */
async function run(rig: ReturnType<typeof createFakeRealtimeRig>, games: Game[], frames: number) {
  for (let frame = 0; frame < frames; frame++) {
    for (const game of games) game.simulation.step(1);
    await rig.clock.advance(1000 / 60);
    if (frame % 3 === 2) {
      rig.server.tick();
      await rig.clock.advance(0);
    }
  }
}

function x(world: World, id: EntityId): number {
  return (componentsOf(world, id).transform as { position: { x: number } }).position.x;
}

Deno.test("the lower-RTT Player simulates the crate; a request moves it to the other", async () => {
  const rig = createFakeRealtimeRig({ tickRateHz: 20 });
  const alice = await createReplicationTestGameWith(await rig.connected());
  const bob = await createReplicationTestGameWith(await rig.connected());
  try {
    const crates = new Map<Game, EntityId>();
    for (const [game, at] of [[alice, 3], [bob, -3]] as const) {
      spawnLocalPlayer(game.world, at);
      crates.set(game, spawnNetworked(game.world, "crate-1", 0));
      const joined = game.client.quickJoin(TEST_LEVEL);
      await rig.clock.advance(0);
      await joined;
    }
    const room = rig.server.room(alice.client.room!.info.roomId)!;
    const netId = room.spawn({
      stableId: "crate-1",
      networked: { delegated: true, transferable: true },
      transform: netTransformAt({ x: 1, y: 0.5, z: 0 }),
    });
    rig.server.authority.rtt.set(alice.client.room!.playerId, 30);
    rig.server.authority.rtt.set(bob.client.room!.playerId, 80);

    await run(rig, [alice, bob], 12);
    const aliceCrate = crates.get(alice)!;
    const bobCrate = crates.get(bob)!;
    assertEquals(ownershipOf(alice.world, aliceCrate), "local");
    assertEquals(ownershipOf(bob.world, bobCrate), "remote");
    assertEquals(room.entities.get(netId)!.ownerPlayerId, alice.client.room!.playerId);
    assertEquals(
      (componentsOf(bob.world, bobCrate).netEntity as { owner: number }).owner,
      alice.client.room!.playerId,
    );
    assertAlmostEquals(x(alice.world, aliceCrate), 1, 1e-3, "teleported to the server's state");

    // Alice moves it; Bob's bound crate follows through interpolation.
    const transform = componentsOf(alice.world, aliceCrate).transform as {
      position: { x: number };
    };
    transform.position.x = 2.5;
    await run(rig, [alice, bob], 30);
    assertAlmostEquals(x(bob.world, bobCrate), 2.5, 0.05);

    // Bob grabs it: Bob owns it locally, Alice holds a kinematic remote copy.
    const answer = bob.client.requestOwnership(netId);
    await rig.clock.advance(0);
    assert((await answer).granted);
    await run(rig, [alice, bob], 6);
    assertEquals(ownershipOf(bob.world, bobCrate), "local");
    assertEquals(ownershipOf(alice.world, aliceCrate), "remote");
    assertEquals(
      (componentsOf(alice.world, aliceCrate).rigidBody as { kind: string }).kind,
      "kinematicPosition",
    );
    assertEquals(
      (componentsOf(bob.world, bobCrate).rigidBody as { kind: string }).kind,
      "dynamic",
    );
  } finally {
    alice.dispose();
    bob.dispose();
    alice.client.close();
    bob.client.close();
    await rig.clock.advance(0);
  }
});
