/**
 * PERF-03 first playable Frame (M18 contract §4.2, §17): the demo's production build in
 * SwiftShader Chromium with the cache off and CDP network throttling (20 Mbit/s down, 5 Mbit/s
 * up, 40 ms latency) reaches its first playable Frame (`__toyart.state().firstPlayableMs`: from
 * navigation start to the first Frame after the start Level is ready and input is attached)
 * within `limits.load.firstPlayableMs` (5 s) of the budget file.
 *
 * On a software GPU (`renderInfo().adapter === "swiftshader"`, as in CI) the limit adds the
 * software-GPU allowance: the Level's measured Pipeline Warm-up (`warmUpMs` of the load report,
 * M21 §18.1), at least `limits.load.softwareGpuAllowanceMs` (1.5 s). SwiftShader compiles every
 * shader on the CPU, synchronously: on M18 a CPU profile of CI runs put 1.8–2.2 s in three's WebGL
 * `_completeCompile` inside the first drawn Frame, while the downloads had finished by about
 * 1.9 s. Since M21 the Pipeline Warm-up compiles every pipeline of the Level before the first
 * playable Frame (REN-41), so that compile time is measured there and follows the runner's load;
 * a real GPU spends a fraction of it and keeps the plain limit. The adapter, the load report, the
 * limit and how it was formed are logged (M21 contract §18.3, note "CI fix, PERF-03 allowance").
 * The limit is a timing budget (`timing_budget.ts`): reported, and enforced only with
 * `TOYART_E2E_TIMING=enforce` (ADR 0136).
 *
 * The served build is the e2e build (automation on), which is the plain build plus the gated
 * automation code; its size is within a few kB of what Players load.
 *
 * @module
 */

import { chromium } from "playwright";
import { readBudgets } from "../../../tools/perf/budgets.ts";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { automationState, DEMO_URL, openAutomationPage, throttleNetwork } from "./perf_page.ts";
import { checkTimingBudget } from "./timing_budget.ts";

Deno.test({
  name: "PERF-03: the demo's first playable Frame within 5 s at 20 Mbit/s",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { limits } = await readBudgets();
    const browser = await chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
    try {
      const opened = await openAutomationPage(
        browser,
        `${DEMO_URL}/?renderer=webgl2&automation=1&seed=1&quality=low`,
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
        await opened.page.waitForFunction(() =>
          // deno-lint-ignore no-window
          window.__toyart!.state().firstPlayableMs !== null
        );
        const { firstPlayableMs } = await automationState(opened.page);
        // deno-lint-ignore no-window
        const adapter = await opened.page.evaluate(() => window.__toyart!.renderInfo().adapter);
        // Where the load went (M21 §18.1): the warm-up is the software GPU's compile time.
        // deno-lint-ignore no-window
        const report = await opened.page.evaluate(() => window.__toyart!.generation.loadReport());
        console.log(`load report: ${JSON.stringify(report)}`);
        const allowanceMs = adapter === "swiftshader"
          ? Math.max(limits.load.softwareGpuAllowanceMs, Math.round(report?.warmUpMs ?? 0))
          : 0;
        const budgetMs = limits.load.firstPlayableMs + allowanceMs;
        const budget = allowanceMs === 0
          ? `budget ${budgetMs} ms`
          : `budget ${budgetMs} ms (${limits.load.firstPlayableMs} ms + ${allowanceMs} ms ` +
            `software-GPU allowance: the Pipeline Warm-up, at least ` +
            `${limits.load.softwareGpuAllowanceMs} ms; adapter ${adapter})`;
        console.log(
          `first playable Frame after ${firstPlayableMs} ms (20 Mbit/s, no cache); ${budget}`,
        );
        checkTimingBudget({
          name: "PERF-03 first playable Frame",
          measuredMs: firstPlayableMs!,
          limitMs: budgetMs,
          detail: budget,
        });
      } finally {
        await opened.close();
      }
    } finally {
      await browser.close();
    }
  },
});
