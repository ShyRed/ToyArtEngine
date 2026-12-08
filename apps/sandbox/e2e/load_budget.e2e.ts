/**
 * PERF-03 first playable Frame (M18 contract §4.2, §17): the demo's production build in
 * SwiftShader Chromium with the cache off and CDP network throttling (20 Mbit/s down, 5 Mbit/s
 * up, 40 ms latency) reaches its first playable Frame (`__toyart.state().firstPlayableMs`: from
 * navigation start to the first Frame after the start Level is ready and input is attached)
 * within `limits.load.firstPlayableMs` (5 s) of the budget file.
 *
 * On a software GPU (`renderInfo().adapter === "swiftshader"`, as in CI) the limit adds
 * `limits.load.softwareGpuAllowanceMs` (1.5 s). SwiftShader compiles every shader on the CPU,
 * synchronously, inside the first drawn Frame: a CPU profile of CI runs put 1.8–2.2 s in three's
 * WebGL `_completeCompile`, while the downloads had finished by about 1.9 s. That compile time
 * follows the runner's load (first playable Frames of 3.6–6.2 s), and a real GPU spends a
 * fraction of it. The adapter, the limit and how it was formed are logged.
 *
 * The served build is the e2e build (automation on), which is the plain build plus the gated
 * automation code; its size is within a few kB of what Players load.
 *
 * @module
 */

import { assert } from "@std/assert";
import { chromium } from "playwright";
import { readBudgets } from "../../../tools/perf/budgets.ts";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { automationState, DEMO_URL, openAutomationPage, throttleNetwork } from "./perf_page.ts";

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
        const allowanceMs = adapter === "swiftshader" ? limits.load.softwareGpuAllowanceMs : 0;
        const budgetMs = limits.load.firstPlayableMs + allowanceMs;
        const budget = allowanceMs === 0
          ? `budget ${budgetMs} ms`
          : `budget ${budgetMs} ms (${limits.load.firstPlayableMs} ms + ${allowanceMs} ms ` +
            `software-GPU allowance, adapter ${adapter})`;
        console.log(
          `first playable Frame after ${firstPlayableMs} ms (20 Mbit/s, no cache); ${budget}`,
        );
        assert(
          firstPlayableMs! <= budgetMs,
          `first playable Frame after ${firstPlayableMs} ms, ${budget}`,
        );
      } finally {
        await opened.close();
      }
    } finally {
      await browser.close();
    }
  },
});
