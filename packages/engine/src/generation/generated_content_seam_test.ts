/**
 * The seam to render's `generatedContent` Resource (M11 contract §11.7, §12.1): when a Plugin
 * provides it, `game.generation.whenIdle()` waits for it, `game.generation.stats()` and
 * `renderInfo().generated` read its counters; without it they report 0.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame, definePlugin, defineResource } from "../../mod.ts";
import {
  generatedContentOf,
  type GeneratedContentSource,
  type GeneratedContentStats,
  NO_GENERATED_CONTENT,
} from "./generated_content_seam.ts";

/** A stand-in for render's Resource: idle after `release()`. */
function fakeGeneratedContent() {
  let release = () => {};
  const idle = new Promise<void>((resolve) => release = resolve);
  let stats: GeneratedContentStats = { ...NO_GENERATED_CONTENT, pendingJobs: 1 };
  const source: GeneratedContentSource = {
    whenIdle: () => idle,
    stats: () => stats,
  };
  const plugin = definePlugin({
    name: "fakeGeneratedContent",
    doc: "Test stand-in for render's generatedContent Resource.",
    resources: [defineResource("generatedContent", { doc: "Fake.", create: () => source })],
  });
  return {
    plugin,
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

Deno.test("generation waits for and reports render's generatedContent Resource", async () => {
  const fake = fakeGeneratedContent();
  const game = createGame({ headless: true, plugins: [fake.plugin] });
  await game.start();
  await game.loadAutomation();
  try {
    let idle = false;
    const waiting = game.generation.whenIdle().then(() => idle = true);
    await new Promise((resolve) => setTimeout(resolve, 10));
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
