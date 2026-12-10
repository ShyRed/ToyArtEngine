/**
 * The seam to render's `generatedContent` Resource (M11 contract §11.7, §12.1): when a Plugin
 * provides it, `game.generation.whenIdle()` waits for it, `game.generation.stats()` and
 * `renderInfo().generated` read its counters; without it they report 0.
 *
 * Since M24 (§3.3, §3.4) `whenIdle()` settles the Work Queues, so the fake registers the
 * `generated-content` queue as render's backend does. The "still waiting" check steps more Frames
 * (the headless Frame source is the next task) than a settle with nothing pending needs, instead of
 * a 10 ms timer: on Linux two `setTimeout(0)` turns fit in 10 ms, on Windows they do not, so a
 * wait that did not see render passed there and failed on CI.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { WorkQueue } from "@toyart/core";
import { createGame, definePlugin, defineResource } from "../../mod.ts";
import {
  generatedContentOf,
  type GeneratedContentSource,
  type GeneratedContentStats,
  NO_GENERATED_CONTENT,
} from "./generated_content_seam.ts";

/**
 * A stand-in for render's Resource and its `generated-content` Work Queue: idle after
 * `finish()`.
 */
function fakeGeneratedContent() {
  let release = () => {};
  const idle = new Promise<void>((resolve) => release = resolve);
  let stats: GeneratedContentStats = { ...NO_GENERATED_CONTENT, pendingJobs: 1 };
  const source: GeneratedContentSource = {
    whenIdle: () => idle,
    stats: () => stats,
  };
  const queue: WorkQueue = {
    name: "generated-content",
    pending: () => stats.pendingJobs,
    completed: () => stats.appliedJobs,
    whenIdle: () => idle,
  };
  const plugin = definePlugin({
    name: "fakeGeneratedContent",
    doc: "Test stand-in for render's generatedContent Resource.",
    resources: [defineResource("generatedContent", { doc: "Fake.", create: () => source })],
  });
  return {
    plugin,
    queue,
    finish() {
      stats = {
        batches: 3,
        instances: 120,
        visibleInstances: 72,
        staticBatches: 1,
        pendingJobs: 0,
        appliedJobs: 4,
      };
      release();
    },
  };
}

/**
 * Headless Frames (next tasks) to step before judging "still waiting": more than the default
 * `quietFrames` (2) a settle with nothing pending would take.
 */
const FRAMES_PAST_A_QUIET_SETTLE = 8;

function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

Deno.test("generation waits for and reports render's generatedContent Resource", async () => {
  const fake = fakeGeneratedContent();
  const game = createGame({ headless: true, plugins: [fake.plugin] });
  await game.start();
  await game.loadAutomation();
  const unregister = game.work.register(fake.queue); // render's backend registers it (§3.4)
  try {
    let idle = false;
    const waiting = game.generation.whenIdle().then(() => idle = true);
    for (let frame = 0; frame < FRAMES_PAST_A_QUIET_SETTLE; frame++) await nextTask();
    assertEquals(idle, false, "still waiting for render");
    fake.finish();
    await waiting;
    assertEquals(game.generation.stats(), {
      poolSize: 0,
      pending: 0,
      applied: 4,
      batches: 3,
      instances: 120,
      jobMs: { last: 0, max: 0, jobs: 0 },
    });
    assertEquals(game.automation!.renderInfo().generated.visibleInstances, 72);
  } finally {
    unregister();
    game.stop();
  }
});

Deno.test("without generatedContent the seam reports nothing", async () => {
  const game = createGame({ headless: true });
  await game.start();
  await game.loadAutomation();
  try {
    assertEquals(generatedContentOf(game.world), null);
  } finally {
    game.stop();
  }
});
