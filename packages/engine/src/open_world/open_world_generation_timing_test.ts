/**
 * Generation timing in `game.openWorld` (M13 §8.6, PERF-10): a Chunk's `generationMs` is the
 * worker time of its Recipe Entity jobs, and `stats().generation` reports
 * `{ jobs, lastMs, maxMs, p95Ms, warmMaxMs }` of the Chunk jobs only.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { EntityId } from "@toyart/core";
import { chunkGenerationTimingOf } from "@toyart/render";
import { openWorldChunk, openWorldTestGame } from "./test_support.ts";

Deno.test("a Chunk's generationMs and stats().generation come from its Recipe Entity jobs", async () => {
  const rig = await openWorldTestGame({
    openWorld: { rings: { simulate: 0, render: 1, lowDetail: 2 } },
  });
  const focus = rig.game.world.spawn({ transform: { position: { x: 32, y: 0, z: 32 } } });
  rig.game.openWorld.focus = focus.id;
  rig.store.set(openWorldChunk(0, 0));
  rig.game.step(2);
  assertEquals(rig.game.openWorld.chunk({ x: 0, z: 0 })?.generationMs, null, "no job yet");
  assertEquals(rig.game.openWorld.stats().generation, {
    jobs: 0,
    lastMs: 0,
    maxMs: 0,
    p95Ms: 0,
    warmMaxMs: 0,
  });

  const timing = chunkGenerationTimingOf(rig.game.world);
  timing.record(0, 0, 11 as unknown as EntityId, 30, false); // the cold first job
  timing.record(0, 0, 11 as unknown as EntityId, 6, true);
  timing.record(1, 0, 12 as unknown as EntityId, 5, true);
  rig.game.step(1);
  assertEquals(rig.game.openWorld.chunk({ x: 0, z: 0 })?.generationMs, 6);
  assertEquals(rig.game.openWorld.chunk({ x: 1, z: 0 })?.generationMs, 5);
  assertEquals(rig.game.openWorld.stats().generation, {
    jobs: 3,
    lastMs: 5,
    maxMs: 30,
    p95Ms: 30,
    warmMaxMs: 6,
  });
  await rig.game.stop();
});
