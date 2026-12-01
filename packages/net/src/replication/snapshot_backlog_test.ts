/**
 * The Snapshot backlog (M09 contract §10.5): while no Tick drains the queue (a hidden tab, Edit
 * Mode, a pause) it holds at most `MAX_QUEUED_SNAPSHOT_SECONDS` of Snapshots; past that the next
 * Tick drops the Remote Copies and resumes the connection, and the full Snapshot of the resume
 * brings them back at the latest state.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { MAX_QUEUED_SNAPSHOT_SECONDS } from "./replication_plugin.ts";
import { replicationStateOf } from "./replication_state.ts";
import { replicationOf } from "./replication_view.ts";
import {
  createReplicationTestGame,
  netTransformAt,
  testSnapshot,
  testSpawn,
  testUpdate,
} from "./testing_world.ts";

Deno.test("a backlog past the cap is dropped and resynchronized through a full Snapshot", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    client.enterRoom(1, 1);
    client.deliver(
      "Snapshot",
      testSnapshot({ full: true, spawns: [testSpawn({ netId: 3 }), testSpawn({ netId: 4 })] }),
    );
    simulation.step(1);
    assertEquals(replicationOf(world)!.remoteCount, 2);

    // No Tick runs (a hidden tab) while the server keeps sending.
    for (let i = 1; i <= 100; i++) {
      client.deliver(
        "Snapshot",
        testSnapshot({
          serverTick: 1 + i,
          serverTimeMs: 1000 + 50 * i,
          updates: [testUpdate({ netId: 3, transform: netTransformAt({ x: i, y: 1, z: 0 }) })],
          despawns: i === 60 ? [4] : [],
        }),
      );
    }
    const state = replicationStateOf(world)!;
    const cap = MAX_QUEUED_SNAPSHOT_SECONDS * client.welcome!.tickRateHz;
    assert(state.queue.length <= cap, `queue ${state.queue.length} > cap ${cap}`);
    assertEquals(state.needsResync, true);

    simulation.step(1);
    assertEquals(replicationOf(world)!.remoteCount, 0, "the unknown remote state is dropped");
    assertEquals(client.status, "reconnecting", "the connection resumes");
    assertEquals(state.needsResync, false);

    // The resume: a Welcome, then a full Snapshot at the latest state.
    client.connectNow();
    client.deliver(
      "Snapshot",
      testSnapshot({
        serverTick: 200,
        serverTimeMs: 7000,
        full: true,
        spawns: [testSpawn({ netId: 3, transform: netTransformAt({ x: 100, y: 1, z: 0 }) })],
      }),
    );
    simulation.step(1);
    const entities = replicationOf(world)!.entities();
    assertEquals(entities.map((entry) => entry.netId), [3]);
    assert(entities[0].entity !== null);
    assertEquals(entities[0].position.x, 100);
  } finally {
    game.dispose();
  }
});
