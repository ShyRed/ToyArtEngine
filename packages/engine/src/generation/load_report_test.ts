/**
 * The generation load report (M21 contract §18.1) on a fake clock: the recorder times a Level load
 * from content applied through the warm-up run's steps, takes the cache lookups, bakes, figures
 * and Impostors of the load, labels the cache with the 80 % rule, and reports the first playable
 * Frame of the first Level.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createLevelWarmUpRun } from "../level_prewarm.ts";
import {
  GenerationLoadRecorder,
  type GenerationLoadSources,
  type GenerationWarmUpSplit,
  loadCacheLabel,
} from "./load_report.ts";

Deno.test("a load is warm when at least 80 % of cache lookups hit", () => {
  assertEquals(loadCacheLabel(8, 2, false), "warm");
  assertEquals(loadCacheLabel(7, 3, false), "cold");
  assertEquals(loadCacheLabel(0, 0, false), "cold");
  assertEquals(loadCacheLabel(10, 0, true), "off");
});

/** Sources the test moves by hand: the clock and every cumulative counter. */
function fakeSources() {
  const state = {
    time: 1_000,
    level: "lookMeadow",
    enabled: true,
    hits: 0,
    misses: 0,
    bakesMs: 0,
    impostorsMs: 0,
    figuresMs: 0,
    firstPlayableMs: null as number | null,
  };
  const sources: GenerationLoadSources = {
    now: () => state.time,
    level: () => state.level,
    cache: () => ({ enabled: state.enabled, hits: state.hits, misses: state.misses }),
    bakesMs: () => state.bakesMs,
    impostorsMs: () => state.impostorsMs,
    figuresMs: () => state.figuresMs,
    firstPlayableMs: () => state.firstPlayableMs,
  };
  return { state, sources };
}

/** One warm-up run whose steps advance the fake clock and counters like a real load. */
async function runLoad(
  recorder: GenerationLoadRecorder,
  state: ReturnType<typeof fakeSources>["state"],
  load: {
    hits: number;
    misses: number;
    bakesMs: number;
    split?: GenerationWarmUpSplit;
  },
): Promise<void> {
  recorder.levelLoaded();
  state.time += 16; // the Frame that starts the prewarm
  const run = createLevelWarmUpRun({
    generationIdle: () => {
      state.time += 120;
      return Promise.resolve();
    },
    figuresIdle: () => {
      state.time += 30;
      state.figuresMs += 90;
      state.hits += load.hits;
      state.misses += load.misses;
      return Promise.resolve();
    },
    bakesIdle: () => {
      state.time += 50;
      state.bakesMs += load.bakesMs;
      state.impostorsMs += 12;
      return Promise.resolve();
    },
    warmUp: () => {
      state.time += 200;
      return Promise.resolve(load.split);
    },
  }, { recorder, now: () => state.time });
  await run(() => {});
}

Deno.test("the recorder times a Level load through the warm-up run's steps", async () => {
  const { state, sources } = fakeSources();
  const recorder = new GenerationLoadRecorder(sources);
  assertEquals(recorder.report(), null, "no load finished yet");
  await runLoad(recorder, state, { hits: 2, misses: 8, bakesMs: 45 });
  assertEquals(recorder.report(), {
    level: "lookMeadow",
    cache: "cold",
    meshesMs: 136,
    bakesMs: 45,
    figuresMs: 90,
    impostorsMs: 12,
    warmUpMs: 200,
    totalMs: 416,
    cacheHits: 2,
    cacheMisses: 8,
    firstPlayableMs: 0,
  });
  state.firstPlayableMs = 2_345.4;
  assertEquals(recorder.report()?.firstPlayableMs, 2_345, "the first Level's first playable Frame");
});

Deno.test("the warm-up's split joins the report when the renderer reports it (M23 §8.3)", async () => {
  const { state, sources } = fakeSources();
  const recorder = new GenerationLoadRecorder(sources);
  await runLoad(recorder, state, { hits: 0, misses: 4, bakesMs: 0 });
  const without = recorder.report()!;
  assertEquals(
    ["compileMs", "hiddenFramesMs", "presentMs"].filter((key) => key in without),
    [],
    "no split reported: the optional fields stay absent",
  );
  await runLoad(recorder, state, {
    hits: 0,
    misses: 4,
    bakesMs: 0,
    split: { compileMs: 120.4, hiddenFramesMs: 60.6, presentMs: 19 },
  });
  const report = recorder.report()!;
  assertEquals(
    [report.compileMs, report.hiddenFramesMs, report.presentMs, report.warmUpMs],
    [120, 61, 19, 200],
    "whole ms, each a part of warmUpMs",
  );
});

Deno.test("a later load counts only its own lookups and bakes; the cache label follows them", async () => {
  const { state, sources } = fakeSources();
  const recorder = new GenerationLoadRecorder(sources);
  await runLoad(recorder, state, { hits: 0, misses: 10, bakesMs: 300 });
  // The same Level again: the bake runner kept counting, so only the difference is this load's.
  await runLoad(recorder, state, { hits: 9, misses: 1, bakesMs: 20 });
  const warm = recorder.report()!;
  assertEquals([warm.cache, warm.cacheHits, warm.cacheMisses], ["warm", 9, 1]);
  assertEquals(warm.bakesMs, 20);
  assertEquals(warm.firstPlayableMs, warm.totalMs, "a later Level is playable after its warm-up");

  state.enabled = false;
  state.level = "lookGlade";
  await runLoad(recorder, state, { hits: 0, misses: 0, bakesMs: 0 });
  const off = recorder.report()!;
  assertEquals([off.level, off.cache], ["lookGlade", "off"]);
  assertEquals(off.bakesMs, state.bakesMs, "another Level: the runner counts from its load");
});

Deno.test("a load superseded by another Level load is not reported", () => {
  const { state, sources } = fakeSources();
  const recorder = new GenerationLoadRecorder(sources);
  recorder.levelLoaded();
  const first = recorder.current()!;
  state.time += 100;
  state.level = "lookGlade";
  recorder.levelLoaded();
  recorder.finish(first);
  assertEquals(recorder.report(), null, "the older load's warm-up does not finish the new one");
  const second = recorder.current()!;
  state.time += 50;
  recorder.finish(second);
  assertEquals(recorder.report()?.level, "lookGlade");
  assertEquals(recorder.report()?.totalMs, 50);
});
