/**
 * The renderer prewarm schedule after Level loads (M03 contract §11.4): a load marks a prewarm as
 * pending, the next rendered Frame starts it once, `idle()` waits for it, a failure is logged, and
 * nothing happens without an attached renderer.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { LoadProgress } from "@toyart/assets";
import type { GenerationLoadRecorder } from "./generation/load_report.ts";
import {
  createLevelPrewarm,
  createLevelWarmUpRun,
  createLoadingSource,
  GAME_LOADING_PHASE_KEYS,
} from "./level_prewarm.ts";

Deno.test("a Level load starts one prewarm at the next rendered Frame", async () => {
  const schedule = createLevelPrewarm();
  let calls = 0;
  schedule.attach(() => {
    calls++;
    return Promise.resolve();
  });
  schedule.frameRendered();
  assertEquals(calls, 0, "no Level loaded yet");
  schedule.levelLoaded();
  assertEquals(calls, 0, "not at the load itself");
  schedule.frameRendered();
  schedule.frameRendered();
  assertEquals(calls, 1);
  await schedule.idle();
});

Deno.test("idle() waits for the pending prewarm's Frame and for the prewarm to finish", async () => {
  const schedule = createLevelPrewarm();
  const order: string[] = [];
  schedule.attach(async () => {
    order.push("prewarm started");
    await Promise.resolve();
    order.push("prewarm done");
  });
  schedule.levelLoaded();
  const idle = schedule.idle().then(() => order.push("idle"));
  await Promise.resolve();
  order.push("frame");
  schedule.frameRendered();
  await idle;
  assertEquals(order, ["frame", "prewarm started", "prewarm done", "idle"]);
});

Deno.test("a failed prewarm is logged, not rethrown; detached or headless schedules do nothing", async () => {
  const logs = captureLogs();
  try {
    const schedule = createLevelPrewarm();
    schedule.attach(() => Promise.reject(new Error("compile failed")));
    schedule.levelLoaded();
    schedule.frameRendered();
    await schedule.idle();
    assertEquals(logs.records.some((r) => r.message.includes("compile failed")), true);

    const headless = createLevelPrewarm();
    headless.levelLoaded();
    headless.frameRendered();
    await headless.idle(); // resolves at once: nothing attached
  } finally {
    logs.dispose();
  }
});

Deno.test("phases: the run reports baking then warmingUp; phase is null when idle (M21 §9.1)", async () => {
  const schedule = createLevelPrewarm();
  const seen: (string | null)[] = [];
  schedule.attach(async (enter) => {
    enter("baking");
    seen.push(schedule.phase);
    await Promise.resolve();
    enter("warmingUp");
    seen.push(schedule.phase);
  });
  assertEquals(schedule.phase, null);
  schedule.levelLoaded();
  schedule.frameRendered();
  await schedule.idle();
  assertEquals(seen, ["baking", "warmingUp"]);
  assertEquals(schedule.phase, null);
  assertEquals(GAME_LOADING_PHASE_KEYS, {
    baking: "engine.loading.baking",
    warmingUp: "engine.loading.warmingUp",
  });
});

Deno.test("createLevelWarmUpRun: generation, figures, bakes, then the warm-up, in their phases (M21 §9.1)", async () => {
  const schedule = createLevelPrewarm();
  const steps: string[] = [];
  const step = (name: string) => async () => {
    await Promise.resolve();
    steps.push(`${name} in ${schedule.phase}`);
  };
  schedule.attach(createLevelWarmUpRun({
    generationIdle: step("generation"),
    figuresIdle: step("figures"),
    bakesIdle: step("bakes"),
    warmUp: step("warmUp"),
  }));
  schedule.levelLoaded();
  schedule.frameRendered();
  await schedule.idle();
  assertEquals(steps, [
    "generation in baking",
    "figures in baking",
    "bakes in baking",
    "warmUp in warmingUp",
  ]);
});

Deno.test("the loading source shows Asset progress, then each Loading Phase until the warm-up is done", async () => {
  const schedule = createLevelPrewarm();
  const level: { progress: Readonly<LoadProgress> | null } = { progress: null };
  const source = createLoadingSource(() => level.progress, schedule);
  const seen: (string | undefined | null)[] = [];
  let release = () => {};
  schedule.attach(async (enter) => {
    enter("baking");
    seen.push(source()?.phase);
    await new Promise<void>((resolve) => (release = resolve));
    enter("warmingUp");
    seen.push(source()?.phase);
  });
  assertEquals(source(), null, "nothing loads");
  level.progress = { loadedItems: 1, totalItems: 2, loadedBytes: 5, totalBytes: 10, fraction: 0.5 };
  assertEquals(source(), level.progress, "a Level loads its Assets");
  level.progress = null;
  schedule.levelLoaded();
  assertEquals(schedule.busy, true);
  assertEquals(source()?.phase, "engine.loading.baking", "waiting for the prewarm's Frame");
  assertEquals(source()?.fraction, 1);
  schedule.frameRendered();
  release();
  await schedule.idle();
  assertEquals(seen, ["engine.loading.baking", "engine.loading.warmingUp"]);
  assertEquals(schedule.busy, false);
  assertEquals(source(), null, "the warm-up is done");
});

Deno.test("an attached recorder hears every Level load", () => {
  const schedule = createLevelPrewarm();
  let loads = 0;
  const recorder = { levelLoaded: () => void loads++ } as unknown as GenerationLoadRecorder;
  schedule.levelLoaded();
  schedule.attach(() => Promise.resolve(), recorder);
  schedule.levelLoaded();
  schedule.attach(null, recorder);
  schedule.levelLoaded();
  assertEquals(loads, 1, "only while attached");
});

Deno.test("a Level loaded during a prewarm starts its run only after the running one ends", async () => {
  const schedule = createLevelPrewarm();
  const order: string[] = [];
  const releases: (() => void)[] = [];
  let runs = 0;
  schedule.attach(async (enter) => {
    const run = ++runs;
    order.push(`run ${run} started`);
    enter("baking");
    await new Promise<void>((resolve) => releases.push(resolve));
    enter("warmingUp");
    order.push(`run ${run} done`);
  });
  schedule.levelLoaded();
  schedule.frameRendered();
  assertEquals(schedule.phase, "baking");
  schedule.levelLoaded(); // Level B loads while Level A's run is still going
  schedule.frameRendered();
  schedule.frameRendered();
  assertEquals(runs, 1, "the second run waits for the first");
  assertEquals(schedule.busy, true);
  const idle = schedule.idle().then(() => order.push("idle"));
  releases[0]();
  while (runs < 2) await Promise.resolve();
  assertEquals(order, ["run 1 started", "run 1 done", "run 2 started"]);
  assertEquals(schedule.phase, "baking", "the second run's phase");
  assertEquals(schedule.busy, true);
  releases[1]();
  await idle;
  assertEquals(order, ["run 1 started", "run 1 done", "run 2 started", "run 2 done", "idle"]);
  assertEquals([schedule.phase, schedule.busy], [null, false]);
});

Deno.test("a Level loaded during a prewarm waits for a Frame rendered after the load", async () => {
  const schedule = createLevelPrewarm();
  let runs = 0;
  let release = () => {};
  schedule.attach(async () => {
    runs++;
    await new Promise<void>((resolve) => (release = resolve));
  });
  schedule.levelLoaded();
  schedule.frameRendered();
  schedule.levelLoaded(); // no Frame since: render.sync has not built the new Level yet
  release();
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assertEquals(runs, 1);
  assertEquals(schedule.busy, true, "still pending");
  schedule.frameRendered();
  assertEquals(runs, 2);
  release();
  await schedule.idle();
});
