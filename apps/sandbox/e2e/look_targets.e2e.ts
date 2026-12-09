/**
 * Look Targets render at every Quality without errors (M21 contract §17.1, §20.1 first row): each
 * of the four Look Target Levels opens on `low` with frozen render time, then switches through
 * `medium`, `high` and `ultra` (`__toyart.setQuality`, the one place a pipeline may be built), and
 * at each Quality:
 *
 * 1. the backend is the run's (`webgl2` in CI, `webgpu` with `TOYART_E2E_WEBGPU=1`, recorded) and
 *    `renderInfo().quality` is the Quality asked for;
 * 2. a 960 × 540 capture is a drawn Frame (not black, not one colour);
 * 3. the page logged no console error, no error code, no TAE2013 (recompile outside a Quality
 *    switch) and no TAE2023 (pipeline count above the Quality's `pipelineBudget`).
 *
 * A Level that does not exist yet (stream T adds them after the integration) is an ignored step
 * with a note. CI runs it in the `look-targets-*` shards: one Level each, the Glade split into
 * `low,medium` and `high,ultra` (`TOYART_E2E_LEVELS`, `TOYART_E2E_QUALITIES`, `level_shard.ts`);
 * the page opens at the first Quality of its shard.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { base64ToBytes } from "../../../tools/visual/rgba_image.ts";
import { undrawnProblem } from "./look_checks.ts";
import { levelAvailable, LOOK_LEVELS, missingLevelNote } from "./look_levels.ts";
import {
  failingLogged,
  launchLookBrowser,
  openLookPage,
  runBackend,
  whenGenerated,
} from "./look_page.ts";
import { unexpectedErrors, waitFrames } from "./perf_page.ts";
import { inLevelShard, levelShardFromEnv, otherShardNote, shardQualities } from "./level_shard.ts";

/** The Qualities in the order the page switches through them (a shard takes a subset). */
const QUALITIES = ["low", "medium", "high", "ultra"] as const;

/** Every problem of the page at its current Quality. */
async function qualityProblems(
  page: Page,
  quality: string,
  consoleErrors: readonly string[],
): Promise<string[]> {
  const problems: string[] = [];
  const info = await page.evaluate(async () => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    const render = t.renderInfo();
    const raw = await t.capturePixels({ width: 960, height: 540, deterministic: true });
    return { backend: render.backend, quality: render.quality, raw };
  });
  if (info.backend !== runBackend()) problems.push(`backend ${info.backend} != ${runBackend()}`);
  if (info.quality !== quality) problems.push(`quality ${info.quality} != ${quality}`);
  const image = {
    width: info.raw.width,
    height: info.raw.height,
    rgba: base64ToBytes(info.raw.rgba),
  };
  const undrawn = undrawnProblem(image);
  if (undrawn !== null) problems.push(undrawn);
  problems.push(...await failingLogged(page));
  problems.push(...unexpectedErrors(consoleErrors).map((text) => `console error: ${text}`));
  return problems;
}

Deno.test({
  name: "M21 §17.1: every Look Target renders at every Quality without errors",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const shard = levelShardFromEnv();
    const qualities = shardQualities(shard, QUALITIES);
    const browser = await launchLookBrowser();
    try {
      for (const level of LOOK_LEVELS) {
        if (!inLevelShard(shard, level.name) || qualities.length === 0) {
          console.log(otherShardNote(level.name, `look targets ${level.name}`));
          continue;
        }
        if (!await levelAvailable(level.name)) {
          console.log(missingLevelNote(level.name, `look targets ${level.name}`));
          for (const quality of qualities) {
            await t.step({ name: `${level.name} at ${quality}`, ignore: true, fn: () => {} });
          }
          continue;
        }
        const opened = await openLookPage(browser, level.name, qualities[0]);
        try {
          for (const quality of qualities) {
            await t.step(`${level.name} at ${quality}`, async () => {
              if (quality !== qualities[0]) {
                await opened.page.evaluate(
                  // deno-lint-ignore no-window
                  (q) => window.__toyart!.setQuality(q as never),
                  quality,
                );
                await whenGenerated(opened.page);
              }
              await waitFrames(opened.page, 3);
              const problems = await qualityProblems(opened.page, quality, opened.consoleErrors);
              assertEquals(problems, [], `${level.name} at ${quality}`);
            });
          }
        } finally {
          await opened.close();
        }
      }
    } finally {
      await browser.close();
    }
  },
});
