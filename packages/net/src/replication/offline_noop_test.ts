/**
 * Invariant 8 of the M09 contract (§15.2 C2): without a Room (no connection, or connected but not
 * joined) the net Systems do nothing: no message, no `netEntity`, no copy, `netTime.connected`
 * false; and `step(1)` with the `net` Plugin allocates nothing (PERF-05 gate, measured only with
 * `--expose-gc`, as `deno task test:alloc` runs it).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createSimulation, defineComponent, definePlugin } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { netSchemaPlugin } from "./networked_component.ts";
import { createReplicationPlugin } from "./replication_plugin.ts";
import { replicationOf } from "./replication_view.ts";
import { FakeRealtimeClient } from "./testing_fake_client.ts";
import {
  componentsOf,
  createReplicationTestGame,
  spawnLocalPlayer,
  spawnNetworked,
  testSnapshot,
  testSpawn,
} from "./testing_world.ts";

Deno.test("offline and outside a Room the net Systems change nothing and send nothing", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    const player = spawnLocalPlayer(world);
    const crate = spawnNetworked(world, "crate-1");
    const sizeBefore = world.size;
    simulation.step(30);
    client.connectNow();
    // A stray Snapshot outside a Room is dropped, never applied.
    client.deliver("Snapshot", testSnapshot({ full: true, spawns: [testSpawn({ netId: 4 })] }));
    simulation.step(30);
    assertEquals(client.sent, []);
    assertEquals(world.size, sizeBefore);
    assertEquals(componentsOf(world, player).netEntity, undefined);
    assertEquals(componentsOf(world, crate).netRemote, undefined, "networked: not held offline");
    assertEquals((componentsOf(world, crate).rigidBody as { kind: string }).kind, "dynamic");
    assertEquals(world.resource("netTime").connected, false);
    const view = replicationOf(world)!;
    assertEquals([view.remoteCount, view.ownedNetIds.length], [0, 0]);
    assertEquals(view.snapshotsApplied, 0, "M23 §3.3: a stray Snapshot is not counted");
  } finally {
    game.dispose();
  }
});

/**
 * A minimal Simulation: the `net` Plugin (and the M10 `netSchema` Plugin) over an idle fake client,
 * an Entity and a networked Entity (M10 invariant 7: offline nothing changes for it).
 */
function offlineSimulation() {
  const Marker = defineComponent("offlineMarker", { doc: "Test marker.", fields: {} });
  const simulation = createSimulation({
    plugins: [
      definePlugin({ name: "offlineTest", components: [Marker] }),
      netSchemaPlugin,
      createReplicationPlugin({
        client: new FakeRealtimeClient(),
        replicate: [],
        findPlayerCharacter: () => null,
        currentLevel: () => "",
      }),
    ],
  });
  simulation.world.spawn({ transform: {}, offlineMarker: {} } as never);
  simulation.world.spawn({ transform: {}, networked: { transferable: true } } as never);
  return simulation;
}

Deno.test({
  name: "step(1) with the net Plugin and no Room allocates nothing",
  ignore: !canMeasureAllocation,
  async fn() {
    const simulation = offlineSimulation();
    try {
      await assertNoAllocation({
        label: "step(1) offline with the net Plugin",
        warmUp: 2_000,
        iterations: 1_000,
        iteration: () => simulation.step(1),
      });
    } finally {
      simulation.dispose();
    }
  },
});
