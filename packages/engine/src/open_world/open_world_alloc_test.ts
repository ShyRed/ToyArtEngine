/**
 * PERF-05 allocation gate for `engine.openWorldStreaming` and `engine.openWorldHold` (M13 §8.1,
 * §8.5): with the simulate and render Chunks built and nothing changing, a streaming Frame (focus,
 * data reads, activation units, LOD, reports, flush) and a hold Tick (a dynamic body and a
 * character inside built Chunks) must not allocate. Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64` (`deno task test:alloc`).
 *
 * The gate calls the streaming step and the hold by hand with the real `ChunkStreamer` and
 * `FrameBudget` and stores keyed by number (the test stores of `test_support.ts` build string
 * keys), so only the engine's own per-Frame work is measured.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { CriticalChunk, Logger, TickTime } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { ChunkStreamer, FrameBudget } from "@toyart/world";
import { loadedGeneration } from "../generation/generation_wiring.ts";
import { holdOpenWorld } from "./open_world_hold.ts";
import { chunkRecordKey, openWorldRuntimeOf } from "./open_world_runtime.ts";
import { openWorldSourcesOf, useOpenWorldSources } from "./open_world_sources.ts";
import { openWorldChunk, openWorldTestGame } from "./test_support.ts";

const log: Logger = {
  category: "engine",
  enabled: () => false,
  debug() {},
  info() {},
  warn(error) {
    throw new Error(`unexpected warning: ${String(error)}`);
  },
  error(error) {
    throw new Error(`unexpected error: ${String(error)}`);
  },
};

Deno.test({
  name: "a steady Open World streaming Frame and hold Tick do not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const { game, link } = await openWorldTestGame({
      openWorld: { rings: { simulate: 1, render: 2, lowDetail: 2 } },
    });
    try {
      const chunks = new Map<number, CriticalChunk>();
      for (let x = -2; x <= 2; x++) {
        for (let z = -2; z <= 2; z++) chunks.set(chunkRecordKey(x, z), openWorldChunk(x, z));
      }
      const store = {
        get: (key: { x: number; z: number }) => chunks.get(chunkRecordKey(key.x, key.z)),
        failure: () => undefined,
        revision: 1,
        heightAt: () => undefined,
      };
      const noSummaries = { get: () => null };
      useOpenWorldSources(game.world, {
        ...openWorldSourcesOf(game.world),
        criticalData: () => store as never,
        summaries: () => noSummaries,
        editLayers: () => null,
        createStreamer: (options) => new ChunkStreamer(options),
        // A clock that stands still: `performance.now()` boxes a fresh number on every read.
        createBudget: () => new FrameBudget(1000, () => 0),
      });
      const runtime = openWorldRuntimeOf(game.world);
      runtime.decidedFor = undefined; // activate again with the real streamer and budget
      const focus = game.world.spawn({ transform: { position: { x: 32, y: 1, z: 32 } } });
      game.openWorld.focus = focus.id;
      const crate = game.world.spawn({
        transform: { position: { x: 20, y: 1, z: 20 } },
        rigidBody: { kind: "dynamic" },
        collider: { shape: { kind: "box" } },
      });
      const walker = game.world.spawn({
        transform: { position: { x: 40, y: 1, z: 40 } },
        characterController: {},
      });
      for (let i = 0; i < 20; i++) game.step(1);
      assertEquals(game.openWorld.stats().chunks.simulate, 9);
      assertEquals(game.openWorld.stats().chunks.render, 16);
      const code = loadedGeneration(game.world)!;
      const characters = [walker];
      const bodies = [crate];
      const none: never[] = [];
      const time = { tick: 100, fixedDelta: 1 / 60 } as TickTime;
      const frame = () => {
        code.streamOpenWorld(game.world, runtime, link, characters, none, log);
        holdOpenWorld(game.world, bodies, characters, time, log);
      };
      await assertNoAllocation({
        label: "engine.openWorldStreaming and engine.openWorldHold, steady",
        // The hold reaches optimized code only after about 4,000 runs; with 2,000 the first window
        // ran mid-tier code (2.2 MB of boxed numbers) and, on a busy machine, the next window's
        // tier-up left 96 KB behind after gc(). 5,000 measures the steady state from the start.
        warmUp: 5_000,
        iteration: frame,
      });
      assertEquals(runtime.holding, false);
    } finally {
      game.stop();
    }
  },
});
