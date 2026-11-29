/**
 * U9 "what players see is what QA-04 captures" (M03 contract §11.6, §16.3): on `referenceDiorama`
 * at 640 × 360, after 30 Ticks and two rendered Frames, a Playwright screenshot of the canvas and a
 * non-deterministic `capturePixels` of the same size (the current Frame) pass the QA-04 comparator
 * with the manifest thresholds. The page passes `ui=0` (M05 §16.6): an element screenshot of the
 * canvas includes Overlay DOM painted over it, while `capturePixels` reads the canvas only.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { compareImages } from "../../../tools/visual/compare_images.ts";
import { readVisualManifest } from "../../../tools/visual/visual_manifest.ts";
import {
  capturePixels,
  distinctColors,
  launchSwiftShader,
  loggedCodes,
  openSandbox,
  renderFrames,
  screenshotImage,
} from "./sandbox_page.ts";

const manifest = await readVisualManifest(new URL("../baselines/manifest.json", import.meta.url));

Deno.test({
  name: "a canvas screenshot and capturePixels of the current Frame pass the comparator (U9)",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await launchSwiftShader();
    try {
      const { width, height } = manifest.capture;
      const { page, consoleErrors } = await openSandbox(
        browser,
        "level=referenceDiorama&quality=high&renderer=webgl2&automation=1&paused=1&ui=0",
        { width, height },
      );
      // deno-lint-ignore no-window
      await page.evaluate(() => window.__toyart!.step(30));
      await renderFrames(page, 2);
      const screenshot = await screenshotImage(page, "[data-toyart-canvas]");
      const captured = await capturePixels(page, { width, height });
      assertEquals([screenshot.width, screenshot.height], [width, height]);
      assert(distinctColors(captured) > 16, "the capture is not blank");
      const result = await compareImages(screenshot, captured, manifest.thresholds);
      assert(
        result.pass,
        `screenshot vs capture: ${result.failure}, diff ${result.diffFraction}, ` +
          `worst tile ${result.maxTileFraction}, mean ΔE ${result.meanDeltaE}`,
      );
      assertEquals((await loggedCodes(page)).filter((code) => code === "TAE2013"), []);
      assertEquals(consoleErrors, []);
    } finally {
      await browser.close();
    }
  },
});
