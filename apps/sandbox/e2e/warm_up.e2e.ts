/**
 * No compile hitch after the Pipeline Warm-up (M21 contract §9.2, §18.3, §20.1): each Look Target
 * Level opens at `high` (live, not frozen), waits for its generated content, and the hero then
 * walks a square for 10 s of scripted play. Fails when:
 *
 * 1. `__toyart.perf().stats.pipelinesSinceWarmUp` is above 0 after the play (a pipeline built in
 *    play is a compile hitch risk; the CI proxy for "no compile hitch longer than 50 ms");
 * 2. the page logged an error, TAE2013 or TAE2023;
 * 3. with `TOYART_E2E_WEBGPU=1` (headed real GPU, recorded on the milestone page): a Frame of the
 *    play took longer than `limits.compileHitchMs` of `tools/perf/budgets.json`.
 *
 * A Level that does not exist yet is an ignored step with a note. Each cold open at `high` takes
 * minutes on SwiftShader, so CI runs one Level per `warm-up-<level>` shard (`TOYART_E2E_LEVELS`,
 * `level_shard.ts`); a Level of another shard is not opened.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { readBudgets } from "../../../tools/perf/budgets.ts";
import { levelAvailable, LOOK_LEVELS, missingLevelNote } from "./look_levels.ts";
import {
  failingLogged,
  launchLookBrowser,
  openLookPage,
  pipelineCounters,
  runBackend,
} from "./look_page.ts";
import { delay } from "./perf_page.ts";
import { inLevelShard, levelShardFromEnv, otherShardNote } from "./level_shard.ts";

/** Scripted play: walk each side of a square for this long, ms (4 × 2.5 s = 10 s). */
const SIDE_MS = 2_500;
const SQUARE: readonly { readonly x: number; readonly y: number }[] = [
  { x: 0, y: 1 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: -1, y: 0 },
];

/** Walks the square in real time; the Game runs its Frames in between. */
async function play(page: Page): Promise<void> {
  for (const direction of SQUARE) {
    await page.evaluate((move) => {
      // deno-lint-ignore no-window
      window.__toyart!.input.setAxis("move", move);
    }, direction);
    await delay(SIDE_MS);
  }
  await page.evaluate(() => {
    // deno-lint-ignore no-window
    window.__toyart!.input.setAxis("move", { x: 0, y: 0 });
  });
}

Deno.test({
  name: "M21 §9.2: no pipeline is built in 10 s of play after the warm-up",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const compileHitchMs = (await readBudgets()).limits.compileHitchMs;
    const shard = levelShardFromEnv();
    const browser = await launchLookBrowser();
    try {
      for (const level of LOOK_LEVELS) {
        if (!inLevelShard(shard, level.name)) {
          console.log(otherShardNote(level.name, `warm-up ${level.name}`));
          continue;
        }
        if (!await levelAvailable(level.name)) {
          console.log(missingLevelNote(level.name, `warm-up ${level.name}`));
          await t.step({ name: level.name, ignore: true, fn: () => {} });
          continue;
        }
        await t.step(level.name, async () => {
          const opening = performance.now();
          const opened = await openLookPage(browser, level.name, "high", { frozen: false });
          try {
            const readyS = ((performance.now() - opening) / 1000).toFixed(0);
            console.log(`warm-up ${level.name}: ready at high after ${readyS} s (cold)`);
            const start = await pipelineCounters(opened.page);
            await play(opened.page);
            const end = await pipelineCounters(opened.page);
            console.log(
              `warm-up ${level.name}: ${end.pipelines} pipelines, ` +
                `${start.pipelinesSinceWarmUp} -> ${end.pipelinesSinceWarmUp} since warm-up`,
            );
            assertEquals(end.pipelinesSinceWarmUp, 0, "pipelines built after the warm-up");
            assertEquals(await failingLogged(opened.page), []);
            if (runBackend() === "webgpu") {
              // The last 600 Frame durations: at 60 fps, the 10 s of play.
              // deno-lint-ignore no-window
              const frames = await opened.page.evaluate(() => window.__toyart!.frameTimes());
              const worst = Math.max(...frames);
              console.log(`warm-up ${level.name}: worst Frame ${worst.toFixed(1)} ms (recorded)`);
              assert(worst <= compileHitchMs, `a Frame took ${worst} ms > ${compileHitchMs} ms`);
            }
          } finally {
            await opened.close();
          }
        });
      }
    } finally {
      await browser.close();
    }
  },
});
