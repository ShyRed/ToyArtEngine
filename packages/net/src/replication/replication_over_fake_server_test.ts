/**
 * Replication over the real realtime client (M09 contract §7, §10): two headless Games, each with
 * the `net` Plugin over a `createRealtimeClient` of the in-memory fake Room server, quick join one
 * Room and see each other's Player Character as a Remote Copy. The other replication tests drive a
 * fake client; this one checks that the real client gives replication what it relies on (the
 * dispatch of Welcome, RoomJoined and Snapshot, `room`, and the Component name table).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createFakeRealtimeRig } from "../testing/fake_realtime_rig.ts";
import { replicationOf } from "./replication_state.ts";
import {
  componentsOf,
  createReplicationTestGameWith,
  spawnLocalPlayer,
  TEST_LEVEL,
} from "./testing_world.ts";

Deno.test("two real clients in one Room see each other's Player Character", async () => {
  const rig = createFakeRealtimeRig({ tickRateHz: 20 });
  const alice = await createReplicationTestGameWith(await rig.connected());
  const bob = await createReplicationTestGameWith(await rig.connected());
  try {
    spawnLocalPlayer(alice.world, 3);
    spawnLocalPlayer(bob.world, -3);
    for (const game of [alice, bob]) {
      const joined = game.client.quickJoin(TEST_LEVEL);
      await rig.clock.advance(0);
      await joined;
    }
    assertEquals(alice.client.room!.info.roomId, bob.client.room!.info.roomId);
    assertEquals(alice.client.components.idOf("toyBadge") !== undefined, true);

    // One second of 60 Hz Ticks on both clients and 20 Hz server Ticks.
    for (let frame = 0; frame < 60; frame++) {
      alice.simulation.step(1);
      bob.simulation.step(1);
      await rig.clock.advance(1000 / 60);
      if (frame % 3 === 2) {
        rig.server.tick();
        await rig.clock.advance(0);
      }
    }

    for (const [viewer, owner, x] of [[bob, alice, 3], [alice, bob, -3]] as const) {
      const view = replicationOf(viewer.world)!;
      assertEquals(view.remoteCount, 1);
      const remote = view.entities().find((entry) => entry.remote);
      assert(remote !== undefined && remote.entity !== null, "the Remote Copy is materialized");
      assertEquals(remote.owner, owner.client.welcome!.playerId);
      const copy = componentsOf(viewer.world, remote.entity);
      assertEquals(copy.netRemote, { restoreKind: "" });
      const position = (copy.transform as { position: { x: number; y: number } }).position;
      assertAlmostEquals(position.x, x, 1e-3);
      assertAlmostEquals(position.y, 1, 1e-3);
      const badge = copy.toyBadge as { label: string; hue: number };
      assertEquals([badge.label, badge.hue], ["me", 120]);
    }
  } finally {
    alice.dispose();
    bob.dispose();
    alice.client.close();
    bob.client.close();
    await rig.clock.advance(0);
  }
});
