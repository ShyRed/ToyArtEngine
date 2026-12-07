/**
 * A11Y-09 Flash Limiter and Luminance Guard (M18 contract §13.7, §17, ADR 0123) with the sandbox
 * fixture Level `flashTest` (`src/levels/flash_test.ts`: a full-screen white board under a dark
 * cover that leaves the view 10 times per second, plus sparkle bursts). On top, the test calls
 * `game.renderer.flash()` 10 times per second from the page for the whole run.
 *
 * Checks over 2 s: the limiter refused flashes (`flashStats.suppressed > 0`), the guarded output
 * never had more than 3 onsets per second (`flashStats.outputOnsetsMaxPerSecond ≤ 3`), and pixel
 * captures taken as fast as the page allows show at most 3 onsets in any second (the onset rule
 * of §13.7 applied to their mean OKLab lightness, `image_metrics.ts`).
 *
 * @module
 */

import { assert } from "@std/assert";
import { chromium } from "playwright";
import { FLASH_LIMIT_PER_SECOND } from "@toyart/engine";
import { base64ToBytes } from "../../../tools/visual/rgba_image.ts";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import {
  type LightnessSample,
  maxOnsetsPerSecond,
  meanLightness,
  onsetTimes,
} from "./image_metrics.ts";
import { openAutomationPage, perf, SANDBOX_URL, waitFrames } from "./perf_page.ts";

/** How long the captures run at least. */
const RUN_MS = 2_000;
/** Captures the onset check needs. */
const MIN_CAPTURES = 8;
/** How long the captures may run to get {@link MIN_CAPTURES}. */
const MAX_RUN_MS = 20_000;

Deno.test({
  name: "A11Y-09: at most 3 full-screen onsets per second with a flashing fixture",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
    try {
      const opened = await openAutomationPage(
        browser,
        `${SANDBOX_URL}/?level=flashTest&quality=low&renderer=webgl2&automation=1&ui=0`,
        { context: { viewport: { width: 640, height: 360 } } },
      );
      const page = opened.page;
      try {
        await waitFrames(page, 10);
        await page.evaluate(() => {
          const game = (globalThis as unknown as {
            game: {
              renderer: { flash(options?: { intensity?: number; durationS?: number }): boolean };
            };
          }).game;
          // 50 ms flashes at 10 Hz: each request is a new onset (a request while a flash is still
          // visible only extends it), so the limiter has onsets to refuse.
          const timer = setInterval(
            () => game.renderer.flash({ intensity: 1, durationS: 0.05 }),
            100,
          );
          Object.assign(globalThis, { __flashTimer: timer });
        });
        const samples: LightnessSample[] = [];
        const start = Date.now();
        // SwiftShader reads pixels back about once per second, so the loop runs past RUN_MS until
        // it has MIN_CAPTURES (bounded by MAX_RUN_MS).
        while (
          Date.now() - start < RUN_MS ||
          (samples.length < MIN_CAPTURES && Date.now() - start < MAX_RUN_MS)
        ) {
          const raw = await page.evaluate(() =>
            // deno-lint-ignore no-window
            window.__toyart!.capturePixels({ width: 160, height: 90 })
          );
          const image = { width: raw.width, height: raw.height, rgba: base64ToBytes(raw.rgba) };
          samples.push({ timeS: (Date.now() - start) / 1000, lightness: meanLightness(image) });
        }
        await page.evaluate(() =>
          clearInterval((globalThis as unknown as { __flashTimer: number }).__flashTimer)
        );
        const stats = (await perf(page)).flash;
        const captured = maxOnsetsPerSecond(onsetTimes(samples));
        console.log(
          `flash stats ${JSON.stringify(stats)}; ${samples.length} captures, ` +
            `${captured} onsets in the busiest second`,
        );
        assert(stats.requested >= 15, `renderer.flash called ${stats.requested} times`);
        assert(stats.suppressed > 0, "the limiter refused flashes beyond 3 per second");
        assert(
          stats.outputOnsetsMaxPerSecond <= FLASH_LIMIT_PER_SECOND,
          `guarded output: ${stats.outputOnsetsMaxPerSecond} onsets per second`,
        );
        assert(samples.length >= MIN_CAPTURES, `only ${samples.length} captures`);
        assert(
          captured <= FLASH_LIMIT_PER_SECOND,
          `captures show ${captured} onsets in one second`,
        );
      } finally {
        await opened.close();
      }
    } finally {
      await browser.close();
    }
  },
});
