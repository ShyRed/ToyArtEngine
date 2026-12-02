/**
 * The `criticalData` Resource (M12 §11.2): present and empty offline (`netSchema` Plugin), reading
 * the client's Critical Data while the `net` Plugin is set up, and back to empty afterwards; the
 * revision only grows. `CriticalChunkStore` bumps its revision on apply, failure and clear.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createSimulation, type CriticalChunk } from "@toyart/core";
import { netSchemaPlugin } from "../replication/networked_component.ts";
import { FakeRealtimeClient } from "../replication/testing_fake_client.ts";
import { createReplicationTestGame } from "../replication/testing_world.ts";
import { criticalOutput, encodeTerrainData } from "./critical_encode.ts";
import { CriticalChunkStore, CriticalDataView } from "./critical_store.ts";
import { loadReceiver } from "./realtime_critical.ts";

function chunkAt(x: number, z: number, revision: number): CriticalChunk {
  return {
    worldId: "w",
    level: "level.test",
    chunk: { x, z },
    revision,
    recipe: "yard.sample",
    outputs: [],
  };
}

Deno.test("the store applies, fails and clears with a growing revision", () => {
  const store = new CriticalChunkStore();
  store.apply(chunkAt(-3, 4, 2));
  assertEquals(store.revision, 1);
  assertEquals(store.get({ x: -3, z: 4 })?.revision, 2);
  assertEquals(store.appliedRevision(-3, 4), 2);
  assertEquals(store.heightAt({ x: -3, z: 4 }, 1, 1), undefined, "no terrain output");
  store.fail(-3, 4, { code: "TAE8945", message: "bad", revision: 3 });
  assertEquals(store.failure({ x: -3, z: 4 })?.code, "TAE8945");
  assertEquals(store.get({ x: -3, z: 4 })?.revision, 2, "data stays on failure");
  store.apply(chunkAt(-3, 4, 3));
  assertEquals(store.failure({ x: -3, z: 4 }), undefined);
  store.clear();
  assertEquals(store.get({ x: -3, z: 4 }), undefined);
  assertEquals(store.revision, 4);
});

Deno.test("the view bumps its revision on attach and detach", () => {
  const view = new CriticalDataView();
  const store = new CriticalChunkStore();
  store.apply(chunkAt(0, 0, 1));
  assertEquals(view.get({ x: 0, z: 0 }), undefined);
  view.attach(store);
  assertEquals(view.revision, 1);
  assertEquals(view.get({ x: 0, z: 0 })?.revision, 1);
  store.apply(chunkAt(0, 0, 2));
  assertEquals(view.revision, 2);
  view.attach(null);
  assertEquals(view.revision, 3);
  assertEquals([...view.chunks()], []);
});

Deno.test("offline the criticalData Resource exists and is empty", () => {
  const simulation = createSimulation({ plugins: [netSchemaPlugin] });
  try {
    const critical = simulation.world.resource("criticalData");
    assertEquals(critical.get({ x: 0, z: 0 }), undefined);
    assertEquals(critical.heightAt({ x: 0, z: 0 }, 1, 1), undefined);
  } finally {
    simulation.dispose();
  }
});

Deno.test("with the net Plugin the Resource reads the client's Critical Data", async () => {
  await loadReceiver(); // the decoder loads with the first Room; deliver() is synchronous
  const game = await createReplicationTestGame();
  const client: FakeRealtimeClient = game.client;
  try {
    client.enterRoom(1, 1, undefined, { worldId: "w" });
    client.deliver("CriticalData", {
      worldId: "w",
      level: "level.test",
      chunkX: 0,
      chunkZ: 0,
      revision: 1,
      recipe: "yard.sample",
      outputs: [
        criticalOutput(
          "ground",
          "terrain",
          200,
          encodeTerrainData({
            samples: 2,
            heights: [2, 2, 2, 2],
          }),
        ),
      ],
    });
    const critical = game.world.resource("criticalData");
    assertEquals(critical.heightAt({ x: 0, z: 0 }, 10, 10), 2);
    const before = critical.revision;
    client.leaveRoomNow();
    assert(critical.revision > before);
    assertEquals(critical.get({ x: 0, z: 0 }), undefined);
  } finally {
    game.dispose();
  }
  assertEquals(game.world.resource("criticalData").get({ x: 0, z: 0 }), undefined);
});
