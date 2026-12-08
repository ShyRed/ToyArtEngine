/**
 * The renderer prewarm schedule after Level loads (M03 contract §11.4): a load marks a prewarm as
 * pending, the next rendered Frame starts it once, `idle()` waits for it, a failure is logged, and
 * nothing happens without an attached renderer.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import {
  createLevelPrewarm,
  createLevelWarmUpRun,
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

Deno.test("createLevelWarmUpRun: generation, bakes, then the warm-up, in their phases (M21 §9.1)", async () => {
  const schedule = createLevelPrewarm();
  const steps: string[] = [];
  const step = (name: string) => async () => {
    await Promise.resolve();
    steps.push(`${name} in ${schedule.phase}`);
  };
  schedule.attach(createLevelWarmUpRun({
    generationIdle: step("generation"),
    bakesIdle: step("bakes"),
    warmUp: step("warmUp"),
  }));
  schedule.levelLoaded();
  schedule.frameRendered();
  await schedule.idle();
  assertEquals(steps, ["generation in baking", "bakes in baking", "warmUp in warmingUp"]);
});
