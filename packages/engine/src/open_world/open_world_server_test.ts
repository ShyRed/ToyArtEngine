/**
 * The Open World path against the real client classes (M13 §7, §8): a headless Game joins the net
 * fake server's Open World Room and streams with the real `RealtimeChunks`, `ChunkStreamer`,
 * `FrameBudget` and stores (no `useOpenWorldSources` stand-ins): the rings request their Chunks in
 * batched `ChunkRequest`s and every simulate and render Chunk settles, the home Chunk with
 * colliders.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { recipesOf } from "@toyart/procgen";
import { createFakeServer } from "../../../net/src/testing/fake_server.ts";
import { createFakeRealtimeServer } from "../../../net/src/testing/fake_realtime_server.ts";
import { createGame } from "../create_game.ts";
import { testRecipeDocument } from "../critical/critical_test_kit.ts";
import { memoryContent } from "../testing/memory_content.ts";
import { openWorldLevel } from "./test_support.ts";

function withHealth(fetchFn: typeof fetch): typeof fetch {
  return (input, init) =>
    new URL(String(input)).pathname === "/healthz"
      ? Promise.resolve(Response.json({ status: "ok" }))
      : fetchFn(input, init);
}

async function until(condition: () => boolean, step: () => void, limit = 600): Promise<void> {
  for (let turn = 0; turn < limit && !condition(); turn++) {
    step();
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert(condition(), "the condition never held");
}

Deno.test("a headless Game streams a fake Open World Room with the real client classes", async () => {
  const http = createFakeServer();
  const realtime = createFakeRealtimeServer();
  for (const level of ["openTest", "level.open-test"]) {
    realtime.openWorld.enableLevel(level, { height: 1 });
  }
  const content = await memoryContent([
    openWorldLevel({ rings: { simulate: 0, render: 1, lowDetail: 2 } }),
  ]);
  const game = createGame({
    headless: true,
    perspective: "full3d",
    assets: content.assets,
    serverUrl: http.url,
    account: { enabled: true },
    net: { fetch: withHealth(http.fetch), webSocket: realtime.webSocket },
    multiplayer: { mode: "auto" },
    level: "level.open-test",
  });
  try {
    await game.start();
    recipesOf(game.world).register(testRecipeDocument(), "project");
    await until(() => game.openWorld.active, () => game.step(1));
    const focus = game.world.spawn({ transform: { position: { x: 32, y: 2, z: 32 } } });
    game.openWorld.focus = focus.id; // headless: no Player Character to follow

    await until(
      () => game.openWorld.chunks().filter((chunk) => chunk.state !== "unloaded").length >= 9,
      () => game.step(1),
    );
    // Asked once the rings exist (before the first streaming Frame there is nothing to wait for).
    const settled = game.openWorld.whenSettled({ timeoutMs: 10_000 });
    let done = false;
    settled.then(() => done = true);
    await until(() => done, () => game.step(1));

    const requests = realtime.receivedOf("ChunkRequest");
    assert(requests.length >= 1);
    // One batched request per Frame, at most 24 outstanding wants (§7.1): the 25th follows a reply.
    assertEquals(requests[0].wants.length, 24);
    assertEquals(requests[0].wants[0], {
      ...requests[0].wants[0],
      chunkX: 0,
      chunkZ: 0,
      detail: "full",
    });
    const wanted = new Set(requests.flatMap((r) => r.wants.map((w) => `${w.chunkX},${w.chunkZ}`)));
    assertEquals(wanted.size, 1 + 8 + 16);
    const home = game.openWorld.chunk({ x: 0, z: 0 })!;
    assertEquals([home.state, home.data, home.colliders], ["simulate", "full", true]);
    assertEquals(game.openWorld.stats().outstandingRequests, 0);
    // The home Chunk's bundle holds the Level (§9); the queue's progress covers held bundles only.
    assertEquals(game.openWorld.stats().assets.loaded >= 1, true);
  } finally {
    game.stop();
  }
});
