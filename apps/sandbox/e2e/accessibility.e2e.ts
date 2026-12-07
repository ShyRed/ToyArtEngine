/**
 * A11Y e2e (M18 contract §13, §17) on the sandbox with its pause Screen, every setting changed
 * through `__toyart.updateSettings` like the settings Screen does:
 *
 * 1. A11Y-03: at text size 200 % the open pause Screen reflows without clipped text at a desktop
 *    and a phone viewport, and `--toy-text-scale` is 2;
 * 2. A11Y-08: with high contrast every text of the pause Screen has a contrast ratio ≥ 7:1 against
 *    its background (computed styles);
 * 3. A11Y-02: a colour vision mode pushes its Style Layer `colorVision.<mode>`;
 * 4. A11Y-04: reduced motion sets the renderer knobs (tilt-shift and camera lag × 0.5) and a
 *    camera shake moves nothing on screen.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { chromium, type Page } from "playwright";
import { base64ToBytes, type RgbaImage } from "../../../tools/visual/rgba_image.ts";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { clippedTexts, contrastRatio, textColourPairs, textScaleVariable } from "./a11y_page.ts";
import { meanDeltaE } from "./image_metrics.ts";
import { openAutomationPage, PHONE_CONTEXT, SANDBOX_URL, waitFrames } from "./perf_page.ts";

const QUERY = "level=platformerCourse&quality=low&renderer=webgl2&automation=1";

/** `__toyart.updateSettings(patch)`, then two Frames. */
async function updateSettings(page: Page, patch: Record<string, unknown>): Promise<void> {
  // deno-lint-ignore no-window
  await page.evaluate((p) => window.__toyart!.updateSettings(p), patch);
  await waitFrames(page, 2);
}

/** Opens the pause Screen with Escape. */
async function openPause(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await page.waitForFunction(() =>
    // deno-lint-ignore no-window
    window.__toyart!.ui().screens.includes("pause")
  );
  await waitFrames(page, 4);
}

async function capture(page: Page): Promise<RgbaImage> {
  const raw = await page.evaluate(() =>
    // deno-lint-ignore no-window
    window.__toyart!.capturePixels({ width: 320, height: 180 })
  );
  return { width: raw.width, height: raw.height, rgba: base64ToBytes(raw.rgba) };
}

Deno.test({
  name: "A11Y: text 200 % reflow, high contrast, colour vision layer, reduced motion",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const browser = await chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
    try {
      for (const [name, context] of [["desktop", {}], ["phone", PHONE_CONTEXT]] as const) {
        await t.step(`A11Y-03: 200 % text reflows on the ${name} viewport`, async () => {
          const opened = await openAutomationPage(browser, `${SANDBOX_URL}/?${QUERY}`, { context });
          try {
            await updateSettings(opened.page, { accessibility: { textScale: 2 } });
            assertEquals(await textScaleVariable(opened.page), 2);
            await openPause(opened.page);
            assertEquals(await clippedTexts(opened.page), []);
            assertEquals(opened.consoleErrors, []);
          } finally {
            await opened.close();
          }
        });
      }

      await t.step("A11Y-08: high contrast text is at least 7:1", async () => {
        const opened = await openAutomationPage(browser, `${SANDBOX_URL}/?${QUERY}`);
        try {
          await updateSettings(opened.page, { accessibility: { highContrast: true } });
          await openPause(opened.page);
          const pairs = await textColourPairs(opened.page);
          assert(pairs.length > 0, "the pause Screen has text");
          const low = pairs.map((pair) => ({
            ...pair,
            ratio: contrastRatio(pair.color, pair.background),
          }))
            .filter((pair) => pair.ratio < 7);
          assertEquals(low, []);
        } finally {
          await opened.close();
        }
      });

      await t.step("A11Y-02: a colour vision mode pushes its Style Layer", async () => {
        const opened = await openAutomationPage(browser, `${SANDBOX_URL}/?${QUERY}`);
        try {
          await updateSettings(opened.page, { accessibility: { colorVision: "deuteranopia" } });
          await opened.page.waitForFunction(() =>
            // deno-lint-ignore no-window
            window.__toyart!.style().layers.some((layer) => layer.id === "colorVision.deuteranopia")
          );
          await updateSettings(opened.page, { accessibility: { colorVision: "off" } });
          await opened.page.waitForFunction(() =>
            // deno-lint-ignore no-window
            !window.__toyart!.style().layers.some((layer) => layer.id.startsWith("colorVision."))
          );
        } finally {
          await opened.close();
        }
      });

      await t.step(
        "A11Y-04: reduced motion halves tilt-shift and lag, and shake moves nothing",
        async () => {
          const opened = await openAutomationPage(
            browser,
            `${SANDBOX_URL}/?level=hello&quality=low&renderer=webgl2&automation=1&ui=0`,
          );
          const page = opened.page;
          try {
            await updateSettings(page, { accessibility: { reduceMotion: "on" } });
            const knobs = await page.evaluate(() => {
              const game = (globalThis as unknown as {
                game: {
                  renderer: { accessibility: { tiltShiftScale: number; cameraLagScale: number } };
                };
              }).game;
              return { ...game.renderer.accessibility };
            });
            assertEquals(knobs.tiltShiftScale, 0.5);
            assertEquals(knobs.cameraLagScale, 0.5);
            await page.evaluate(() => {
              // deno-lint-ignore no-window
              const t = window.__toyart!;
              t.pause();
              for (const camera of t.find({ with: ["camera"] })) {
                t.set(camera, "camera", { trauma: 1 });
              }
            });
            await waitFrames(page, 3);
            const first = await capture(page);
            await waitFrames(page, 3);
            const deltaE = meanDeltaE(first, await capture(page));
            assert(deltaE < 0.002, `the shaken view moved: mean ΔE ${deltaE.toFixed(4)}`);
          } finally {
            await opened.close();
          }
        },
      );
    } finally {
      await browser.close();
    }
  },
});
