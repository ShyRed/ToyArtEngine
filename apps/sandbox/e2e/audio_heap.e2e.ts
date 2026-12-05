/**
 * The M14 audio heap e2e test (contract §19.1 row 7; CI shard `audio`): 60 s in the sound garden
 * with audio running, the block tower toppled and the ambience playing (wind bed, bird and creak
 * emitters). The used JS heap after a forced garbage collection (CDP `HeapProfiler.collectGarbage`,
 * then `Runtime.getHeapUsage`) at 10 s and at 60 s differs by less than 2 MB: the per-Frame audio
 * work (spatial updates, zones, ambience timers, impacts, voice reaping) does not grow the heap.
 * The allocation-free claim itself is the PERF-05 gate `packages/audio/src/audio_alloc_test.ts`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { CDPSession, Page } from "playwright";
import {
  type AudioPageGlobals,
  launchAudioBrowser,
  openSoundGarden,
  recentPlays,
  unlockAudio,
} from "./audio_page.ts";

/** When the two heap samples are taken, ms after the tower was toppled. */
const FIRST_SAMPLE_MS = 10_000;
const SECOND_SAMPLE_MS = 60_000;
/** Largest allowed growth between the samples, bytes. */
const MAX_HEAP_GROWTH_BYTES = 2 * 1024 * 1024;

/** Used JS heap after a forced full garbage collection, bytes. */
async function heapAfterGc(cdp: CDPSession): Promise<number> {
  await cdp.send("HeapProfiler.collectGarbage");
  await cdp.send("HeapProfiler.collectGarbage");
  const usage = await cdp.send("Runtime.getHeapUsage");
  return usage.usedSize;
}

/** Waits until `ms` have passed since `start` (Date.now()). */
async function waitUntil(page: Page, start: number, ms: number): Promise<void> {
  const left = start + ms - Date.now();
  if (left > 0) await page.waitForTimeout(left);
}

Deno.test({
  name: "audio heap: 60 s in the sound garden with the tower toppled grows the heap by < 2 MB",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await launchAudioBrowser();
    try {
      const { page, consoleErrors } = await openSoundGarden(browser);
      await unlockAudio(page);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("HeapProfiler.enable");
      await page.evaluate(() =>
        (globalThis as unknown as AudioPageGlobals).game!.world.resource("soundGarden")
          .requestTopple()
      );
      const start = Date.now();
      await waitUntil(page, start, FIRST_SAMPLE_MS);
      const first = await heapAfterGc(cdp);
      await waitUntil(page, start, SECOND_SAMPLE_MS);
      const second = await heapAfterGc(cdp);
      const stats = await page.evaluate(() =>
        (globalThis as unknown as AudioPageGlobals).__toyart!.audio.stats()
      );
      const plays = await recentPlays(page);
      const growth = second - first;
      console.log(
        `audio heap: ${(first / 1048576).toFixed(2)} MB at 10 s, ${
          (second / 1048576).toFixed(2)
        } MB at 60 s (growth ${(growth / 1024).toFixed(0)} KB); stats ${JSON.stringify(stats)}`,
      );
      assertEquals(stats.state, "running");
      assert(
        // Only the garden's bird emitter plays sfx.plink, at a point rather than an Entity.
        plays.some((play) => play.key === "sfx.plink" && play.entity === null),
        `the ambience emitters fired: ${JSON.stringify(plays.map((play) => play.key))}`,
      );
      assert(
        Math.abs(growth) < MAX_HEAP_GROWTH_BYTES,
        `heap changed by ${(growth / 1024).toFixed(0)} KB between 10 s and 60 s`,
      );
      assertEquals(consoleErrors, [], "console errors");
    } finally {
      await browser.close();
    }
  },
});
