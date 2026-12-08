/**
 * PERF-03 cold and PERF-14 warm on the Look Target Levels (M21 contract §18.1, §18.3, §20.1): each
 * Look Target opens from the production build in SwiftShader Chromium at the M18 throttle (20
 * Mbit/s down, 5 up, 40 ms, HTTP cache off) in a fresh browser context:
 *
 * 1. **Cold** with `?nocache=1` (the Generation Cache bypassed): the first playable Frame
 *    (`__toyart.state().firstPlayableMs`) within `limits.load.firstPlayableMs`, plus
 *    `limits.load.softwareGpuAllowanceMs` on a software GPU; the load report
 *    (`__toyart.generation.loadReport()`) names the Level and says `cache: "off"`.
 * 2. **Warm**: the same page reloads twice in the same context with the cache on (the first reload
 *    fills it); the second report must say `cache: "warm"` and its `totalMs` must be at most
 *    `limits.generation.warmCacheRatio` × the cold `totalMs`.
 *
 * A Level that does not exist yet is an ignored step with a note. Runs in the `look-load` CI
 * shard.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import type { GenerationLoadReport } from "@toyart/engine";
import { readBudgets } from "../../../tools/perf/budgets.ts";
import { levelAvailable, LOOK_LEVELS, missingLevelNote } from "./look_levels.ts";
import { launchLookBrowser, lookUrl } from "./look_page.ts";
import { automationState, openAutomationPage, throttleNetwork } from "./perf_page.ts";

/**
 * Waits for the load report of the Level (`names`: its `?level=` name and Asset ID, whichever the
 * report uses) after a (re)load and returns it.
 */
async function loadReport(page: Page, names: readonly string[]): Promise<GenerationLoadReport> {
  await page.waitForFunction(
    // deno-lint-ignore no-window
    (accepted) => accepted.includes(window.__toyart?.generation.loadReport()?.level ?? ""),
    names,
  ).catch((error: unknown) => {
    throw new Error(
      `no load report for ${names.join(" / ")}: __toyart.generation.loadReport() must record ` +
        `the last Level load (M21 contract §18.1) (${error})`,
    );
  });
  // deno-lint-ignore no-window
  return (await page.evaluate(() => window.__toyart!.generation.loadReport()))!;
}

/** Reloads the page and waits until the automation is ready again. */
async function reload(page: Page): Promise<void> {
  await page.reload();
  // deno-lint-ignore no-window
  await page.waitForFunction(() => window.__toyart?.state().ready === true);
}

/** One line of the load report for the log. */
function describe(label: string, report: GenerationLoadReport): string {
  return `${label}: total ${report.totalMs} ms (meshes ${report.meshesMs}, bakes ${report.bakesMs}, ` +
    `figures ${report.figuresMs}, Impostors ${report.impostorsMs}, warm-up ${report.warmUpMs}), ` +
    `cache ${report.cache} ${report.cacheHits}/${report.cacheHits + report.cacheMisses}, ` +
    `first playable ${report.firstPlayableMs} ms`;
}

Deno.test({
  name: "M21 §18.3: Look Targets load within PERF-03 cold, and the cache halves generation",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const { limits } = await readBudgets();
    const browser = await launchLookBrowser();
    try {
      for (const level of LOOK_LEVELS) {
        if (!await levelAvailable(level.name)) {
          console.log(missingLevelNote(level.name, `look load ${level.name}`));
          await t.step({ name: level.name, ignore: true, fn: () => {} });
          continue;
        }
        await t.step(level.name, async () => {
          const opened = await openAutomationPage(
            browser,
            // `low`, like the M18 PERF-03 check of the demo (the mobile-shaped load budget).
            lookUrl(level.name, "low", { frozen: false, extra: { nocache: "1" } }),
            {
              beforeGoto: (page, context) =>
                throttleNetwork(page, context, {
                  downMbit: limits.load.throttleMbit,
                  upMbit: 5,
                  latencyMs: 40,
                }),
            },
          );
          try {
            const page = opened.page;
            const names = [level.name, level.assetId];
            const cold = await loadReport(page, names);
            console.log(describe(`${level.name} cold`, cold));
            assertEquals(cold.cache, "off", "?nocache=1 bypasses the Generation Cache");
            const { firstPlayableMs } = await automationState(page);
            // deno-lint-ignore no-window
            const adapter = await page.evaluate(() => window.__toyart!.renderInfo().adapter);
            const allowanceMs = adapter === "swiftshader" ? limits.load.softwareGpuAllowanceMs : 0;
            const budgetMs = limits.load.firstPlayableMs + allowanceMs;
            assert(
              firstPlayableMs !== null && firstPlayableMs <= budgetMs,
              `${level.name}: first playable Frame after ${firstPlayableMs} ms > ${budgetMs} ms`,
            );
            // The same page with the cache on: the first reload fills it, the second is warm.
            await page.evaluate(() => {
              const url = new URL(location.href);
              url.searchParams.delete("nocache");
              history.replaceState(null, "", url);
            });
            await reload(page);
            console.log(describe(`${level.name} filling`, await loadReport(page, names)));
            await reload(page);
            const warm = await loadReport(page, names);
            console.log(describe(`${level.name} warm`, warm));
            assertEquals(warm.cache, "warm");
            const limitMs = limits.generation.warmCacheRatio * cold.totalMs;
            assert(
              warm.totalMs <= limitMs,
              `${level.name}: warm generation ${warm.totalMs} ms > ${limitMs.toFixed(0)} ms ` +
                `(${limits.generation.warmCacheRatio} × cold ${cold.totalMs} ms)`,
            );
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
