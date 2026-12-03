/**
 * M13 §7.2: released Chunks keep their Critical Data in an LRU of 64; the oldest beyond it lose
 * their data, a Chunk requested again leaves the LRU, and a Room change forgets everything.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { criticalOutput, encodeTerrainData } from "../critical/critical_encode.ts";
import { loadReceiver } from "../critical/realtime_critical.ts";
import type { OpenWorldInfo } from "../generated/protocol.g.ts";
import { FAKE_ROOM_INFO, FakeRealtimeClient } from "../replication/testing_fake_client.ts";
import { RELEASED_CHUNK_CACHE_SIZE } from "./realtime_chunks.ts";

const INFO: OpenWorldInfo = {
  homeChunkX: 0,
  homeChunkZ: 0,
  simulateRadius: 1,
  renderRadius: 3,
  lowDetailRadius: 6,
  bounded: false,
  minChunkX: 0,
  minChunkZ: 0,
  maxChunkX: 0,
  maxChunkZ: 0,
  requestSlack: 1,
  maxQueuedRequests: 32,
  editsPerSecond: 10,
  canEdit: true,
};

const TERRAIN = criticalOutput(
  "terrain",
  "terrain",
  200,
  encodeTerrainData({ samples: 2, heights: [0, 0, 0, 0] }),
);

Deno.test("released Chunks stay cached up to 64; older ones lose their Critical Data", async () => {
  await loadReceiver();
  const client = new FakeRealtimeClient();
  client.enterRoom(1, 1, { ...FAKE_ROOM_INFO, openWorld: true }, { worldId: "w", openWorld: INFO });
  const count = RELEASED_CHUNK_CACHE_SIZE + 2;
  for (let x = 0; x < count; x++) {
    client.chunks.request([{ key: { x, z: 0 }, detail: "full", priority: "ahead" }]);
    client.deliver("CriticalData", {
      worldId: "w",
      level: FAKE_ROOM_INFO.level,
      chunkX: x,
      chunkZ: 0,
      revision: 1,
      recipe: "level.recipe",
      outputs: [TERRAIN],
    });
  }
  for (let x = 0; x < count; x++) client.chunks.release([{ x, z: 0 }]);
  assertEquals(client.chunks.known({ x: 0, z: 0 }), null, "evicted");
  assertEquals(client.chunks.known({ x: 1, z: 0 }), null, "evicted");
  assertEquals(client.chunks.known({ x: 2, z: 0 })?.revision, 1, "still cached");
  client.chunks.request([{ key: { x: 2, z: 0 }, detail: "full", priority: "now" }]);
  client.chunks.release([{ x: 70, z: 0 }, { x: 71, z: 0 }]);
  assertEquals(client.chunks.known({ x: 2, z: 0 })?.revision, 1, "wanted again: not in the LRU");
  assertEquals(client.chunks.known({ x: 3, z: 0 }), null);
  client.leaveRoomNow();
  assertEquals(client.chunks.known({ x: 2, z: 0 }), null);
  assertEquals(client.chunks.info, null);
});
