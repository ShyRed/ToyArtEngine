/**
 * PERF-03 cold and PERF-14 warm on the Look Target Levels (M21 contract §18.1, §18.3, §20.1): each
 * Look Target opens from the production build in SwiftShader Chromium at the M18 throttle (20
 * Mbit/s down, 5 up, 40 ms, HTTP cache off) in a fresh browser context:
 *
 * 1. **Cold** with `?nocache=1` (the Generation Cache bypassed): the load report
 *    (`__toyart.generation.loadReport()`) names the Level and says `cache: "off"`, and the first
 *    playable Frame (`__toyart.state().firstPlayableMs`) is within
 *    `limits.load.lookSoftwareGpuFirstPlayableMs` on a software GPU (SwiftShader generates,
 *    compiles and draws on the CPU; provisional until CI numbers are accepted), else within
 *    `limits.load.firstPlayableMs`. PERF-03 itself is judged on the real-GPU reference run
 *    recorded on the milestone page (M21 §18.3 note).
 * 2. **Warm**: the same page reloads twice in the same context with the cache on (the first reload
 *    fills it, and its deferred bakes are drained into the cache); the second report must say
 *    `cache: "warm"`. Its generation work (`totalMs` without the Pipeline Warm-up's `warmUpMs`,
 *    plus the deferred Texture Bakes, timed by draining `__toyart.generation.whenIdle()`) must be
 *    at most `limits.generation.warmCacheRatio` × the cold one measured the same way: cache misses
 *    bake after the first playable Frame (M21 §11.2), so the report's `totalMs` alone no longer
 *    holds them, and the warm-up compiles the same pipelines on both loads (the Generation Cache
 *    stores no pipeline), so it is no generation work the cache could halve.
 *
 * Both limits are timing budgets (`timing_budget.ts`): reported, and enforced only with
 * `TOYART_E2E_TIMING=enforce` (ADR 0136); the load report's `cache` value is always asserted. A missing Level
 * file fails the test. Runs in the `look-load` CI
 * shard.
 *
 * M24 §7.3 (ADR 0132): the warm checks of a shard share one Generation Cache context
 * (`shared_cache_context.ts`). The cold-then-warm identical-pixels test that was planned here was
 * removed (§7.3 implementation note (CI)): the visual baselines already compare warm shared-context
 * captures with accepted images.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import type { GenerationLoadReport } from "@toyart/engine";
import { readBudgets } from "../../../tools/perf/budgets.ts";
import { LOOK_LEVELS, requireLevel } from "./look_levels.ts";
import { launchLookBrowser, lookUrl } from "./look_page.ts";
import { automationState, openAutomationPage, throttleNetwork } from "./perf_page.ts";
import { checkTimingBudget } from "./timing_budget.ts";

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

/**
 * Wall time of `__toyart.generation.whenIdle()` after the load report: the Texture Bakes the cache
 * missed render after the first playable Frame (M21 §11.2), so the report's `totalMs` leaves them
 * out; draining them here measures that deferred work (and stores it in the cache).
 */
async function deferredBakesMs(page: Page): Promise<number> {
  const started = performance.now();
  // deno-lint-ignore no-window
  await page.evaluate(() => window.__toyart!.generation.whenIdle());
  return Math.round(performance.now() - started);
}

/** Reloads the page and waits until the automation is ready again. */
async function reload(page: Page): Promise<void> {
  await page.reload();
  // deno-lint-ignore no-window
  await page.waitForFunction(() => window.__toyart?.state().ready === true);
}

/** The report's generation work: its `totalMs` without the Pipeline Warm-up (see the module doc). */
function generationMs(report: GenerationLoadReport): number {
  return report.totalMs - report.warmUpMs;
}

/** One line of the load report for the log. */
function describe(label: string, report: GenerationLoadReport): string {
  return `${label}: total ${report.totalMs} ms (meshes ${report.meshesMs}, bakes ${report.bakesMs}, ` +
    `figures ${report.figuresMs}, Impostors ${report.impostorsMs}, warm-up ${report.warmUpMs}), ` +
    `cache ${report.cache} ${report.cacheHits}/${report.cacheHits + report.cacheMisses}, ` +
    `first playable ${report.firstPlayableMs} ms`;
}

Deno.test({
  name: "M21 §18.3: Look Targets load within their cold budget, and the cache halves generation",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const { limits } = await readBudgets();
    const browser = await launchLookBrowser();
    try {
      for (const level of LOOK_LEVELS) {
        await requireLevel(level.name);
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
            const budgetMs = adapter === "swiftshader"
              ? limits.load.lookSoftwareGpuFirstPlayableMs
              : limits.load.firstPlayableMs;
            assert(firstPlayableMs !== null, `${level.name}: no first playable Frame recorded`);
            checkTimingBudget({
              name: `${level.name}: first playable Frame (cold)`,
              measuredMs: firstPlayableMs,
              limitMs: budgetMs,
              detail: `adapter ${adapter}`,
            });
            const coldDeferredMs = await deferredBakesMs(page);
            console.log(`${level.name} cold: deferred bakes ${coldDeferredMs} ms`);
            // The same page with the cache on: the first reload fills it, the second is warm.
            await page.evaluate(() => {
              const url = new URL(location.href);
              url.searchParams.delete("nocache");
              history.replaceState(null, "", url);
            });
            await reload(page);
            console.log(describe(`${level.name} filling`, await loadReport(page, names)));
            // Cache misses bake after the first playable Frame: let them land in the cache.
            await deferredBakesMs(page);
            await reload(page);
            const warm = await loadReport(page, names);
            console.log(describe(`${level.name} warm`, warm));
            assertEquals(warm.cache, "warm");
            // Generation work = the report's total without the warm-up, plus the deferred bakes.
            const warmMs = generationMs(warm) + await deferredBakesMs(page);
            const coldMs = generationMs(cold) + coldDeferredMs;
            const limitMs = limits.generation.warmCacheRatio * coldMs;
            console.log(
              `${level.name}: generation warm ${warmMs} ms, cold ${coldMs} ms, ` +
                `limit ${limitMs.toFixed(0)} ms`,
            );
            checkTimingBudget({
              name: `${level.name}: warm generation`,
              measuredMs: warmMs,
              limitMs,
              detail: `${limits.generation.warmCacheRatio} × cold ${coldMs} ms`,
            });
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
