/**
 * The Look Target Levels end to end (M21 contract §9.2, §17.1, §20.1), one page per Level:
 *
 * 1. **Warm-up** (§9.2, when the run checks `high`): the Level opens cold at `high` with live
 *    render time and waits for its generated content; then the hero walks a square for 10 s of
 *    scripted play. Fails when `__toyart.perf().stats.pipelinesSinceWarmUp` is above 0 after the
 *    play (a pipeline built in play is a compile hitch risk; the CI proxy for "no compile hitch
 *    longer than 50 ms"), when the page logged an error, TAE2013 or TAE2023, and with
 *    `TOYART_E2E_WEBGPU=1` (headed real GPU, recorded on the milestone page) when a Frame of the
 *    play took longer than `limits.compileHitchMs` of `tools/perf/budgets.json`.
 * 2. **Every Quality** (§17.1): the page starts at the Quality it opened with and switches through
 *    the others (`__toyart.setQuality`, the one place a pipeline may be built); at each, the
 *    backend is the run's (`webgl2` in CI, `webgpu` with `TOYART_E2E_WEBGPU=1`, recorded),
 *    `renderInfo().quality` is the Quality asked for, a 960 × 540 capture is a drawn Frame (not
 *    black, not one colour), and the page logged no console error, error code, TAE2013 or TAE2023.
 * 3. **Render nodes** (§20.1): right after the Quality's check, the `M21_RENDER_NODES` entries on
 *    this Level at that Quality draw their smoke Frame (`render_nodes.e2e.ts` runs the entries on
 *    other Levels). An entry without a style is this page at this Quality, so the Quality check's
 *    capture is its smoke Frame (`needsOwnCapture`); an entry with a style captures on its own.
 *
 * On SwiftShader the page is 160 × 90 (`checkViewport`): the 960 × 540 captures render at their own
 * size, and the warm-ups, Quality switches and Frames in between stay cheap.
 *
 * A missing Level file fails the test. CI runs one Level per `look-<level>` shard
 * (`TOYART_E2E_LEVELS`), a Level split over two shards by Quality where one would take too long
 * (`TOYART_E2E_QUALITIES`, `level_shard.ts`): the shard with `high` opens there and runs the
 * warm-up; the other opens at its first Quality.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { readBudgets } from "../../../tools/perf/budgets.ts";
import { LOOK_LEVELS, LOOK_QUALITIES, requireLevel } from "./look_levels.ts";
import { checkViewport, launchLookBrowser, openWarmLookPage } from "./look_page.ts";
import {
  nodeProblems,
  qualityProblems,
  switchQuality,
  warmUpProblems,
} from "./look_checks_page.ts";
import { levelShardFromEnv, lookLevelPlan, otherShardNote } from "./level_shard.ts";
import { M21_RENDER_NODES, needsOwnCapture } from "./render_nodes_list.ts";

Deno.test({
  name:
    "M21 §9.2, §17.1, §20.1: each Look Target warms up, renders at every Quality and draws its render nodes",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const compileHitchMs = (await readBudgets()).limits.compileHitchMs;
    const shard = levelShardFromEnv();
    const browser = await launchLookBrowser();
    try {
      for (const level of LOOK_LEVELS) {
        const plan = lookLevelPlan(shard, level.name, LOOK_QUALITIES);
        if (plan === null) {
          console.log(otherShardNote(level.name, `look targets ${level.name}`));
          continue;
        }
        await requireLevel(level.name);
        const opening = performance.now();
        const opened = await openWarmLookPage(
          browser,
          level.name,
          plan.qualities[0],
          { frozen: false },
          checkViewport(),
        );
        try {
          const readyS = ((performance.now() - opening) / 1000).toFixed(0);
          console.log(
            `look targets ${level.name}: ready at ${plan.qualities[0]} after ${readyS} s`,
          );
          if (plan.warmUp) {
            await t.step(`${level.name}: no pipeline after the warm-up`, async () => {
              const label = `warm-up ${level.name}`;
              assertEquals(await warmUpProblems(opened.page, label, compileHitchMs), []);
            });
          }
          for (const quality of plan.qualities) {
            let qualityChecked: string[] = ["not checked"];
            await t.step(`${level.name} at ${quality}`, async () => {
              await switchQuality(opened.page, quality);
              qualityChecked = await qualityProblems(opened.page, quality, opened.consoleErrors);
              assertEquals(qualityChecked, [], `${level.name} at ${quality}`);
            });
            const nodes = M21_RENDER_NODES.filter((node) =>
              node.level === level.name && node.quality === quality
            );
            for (const node of nodes) {
              await t.step(`${node.label} (${level.name} at ${quality})`, async () => {
                // Without a style the entry is this page at this Quality: its check drew it.
                const problems = needsOwnCapture(node)
                  ? await nodeProblems(opened, node)
                  : qualityChecked;
                assertEquals(problems, [], `${node.label}: ${node.why}`);
              });
            }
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
