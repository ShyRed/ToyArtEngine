/**
 * PERF-03 first playable Frame (M18 contract §4.2, §17): the demo's production build in
 * SwiftShader Chromium with the cache off and CDP network throttling (20 Mbit/s down, 5 Mbit/s
 * up, 40 ms latency) reaches its first playable Frame (`__toyart.state().firstPlayableMs`: from
 * navigation start to the first Frame after the start Level is ready and input is attached)
 * within `limits.load.firstPlayableMs` (5 s) of the budget file.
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
        console.log(`first playable Frame after ${firstPlayableMs} ms (20 Mbit/s, no cache)`);
        assert(
          firstPlayableMs! <= limits.load.firstPlayableMs,
          `first playable Frame after ${firstPlayableMs} ms, budget ${limits.load.firstPlayableMs} ms`,
        );
      } finally {
        await opened.close();
      }
    } finally {
      await browser.close();
    }
  },
});
