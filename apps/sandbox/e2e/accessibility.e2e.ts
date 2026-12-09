/**
 * A11Y e2e (M18 contract §13, §17) on the sandbox with its pause Screen, every setting changed
 * through `__toyart.updateSettings` like the settings Screen does:
 *
 * 1. A11Y-03: at text size 200 % no text is cut off or leaves its panel (HUD, a toast, the pause
 *    Screen, every tab of the default settings Screen and, on the phone, the touch layout Screen)
 *    at a desktop (1280x720) and a phone (390x844) viewport, and `--toy-text-scale` is 2;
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

/** The desktop viewport of the 200 % reflow exit criterion (M18 §13.3). */
const DESKTOP_CONTEXT = { viewport: { width: 1280, height: 720 } };

/** The tabs of the default settings Screen (M16 §17.1). */
const SETTINGS_TABS = ["graphics", "audio", "controls", "accessibility", "language"] as const;

/** Opens a default Screen over the open ones through the sandbox's `openDefaultScreen` (main.ts). */
async function openDefaultScreen(page: Page, name: string): Promise<void> {
  await page.evaluate(
    (screen) =>
      (globalThis as unknown as { openDefaultScreen(name: string): Promise<void> })
        .openDefaultScreen(screen),
    name,
  );
  await page.waitForFunction((screen) =>
    // deno-lint-ignore no-window
    window.__toyart!.ui().screens.at(-1) === screen, name);
  await waitFrames(page, 4);
}

/** Shows a long warning toast (the toast slot is part of the 200 % reflow check). */
async function showToast(page: Page): Promise<void> {
  await page.evaluate(() =>
    (globalThis as unknown as {
      game: { ui: { toasts: { show(toast: { text: string; kind: string }): void } } };
    }).game.ui.toasts.show({
      text: "The connection to the Game server was lost. Your progress is kept on this device.",
      kind: "warning",
    })
  );
  await waitFrames(page, 2);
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
      for (
        const [name, context] of [["desktop", DESKTOP_CONTEXT], ["phone", PHONE_CONTEXT]] as const
      ) {
        await t.step(`A11Y-03: 200 % text reflows on the ${name} viewport`, async () => {
          const opened = await openAutomationPage(browser, `${SANDBOX_URL}/?${QUERY}`, { context });
          try {
            const page = opened.page;
            await updateSettings(page, { accessibility: { textScale: 2 } });
            assertEquals(await textScaleVariable(page), 2);
            await showToast(page);
            await openPause(page);
            assertEquals(await clippedTexts(page), [], "pause Screen, HUD and toast");
            await openDefaultScreen(page, "engine.menu.settings");
            for (const tab of SETTINGS_TABS) {
              await page.click(`button[role='tab'][data-toy-tab='${tab}']`);
              await page.waitForSelector(`[role='tabpanel'][data-toy-tab='${tab}']`);
              await waitFrames(page, 4);
              assertEquals(await clippedTexts(page), [], `settings tab ${tab}`);
            }
            if (name === "phone") {
              await openDefaultScreen(page, "engine.menu.touchLayout");
              assertEquals(await clippedTexts(page), [], "touch layout Screen");
            }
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
            // The fresh context's Generation Cache is empty, so the Level's Texture Bakes render
            // in play after the first playable Frame (M21 §11.2): one landing between the two
            // captures changes the ground (mean ΔE 0.0053), not the shake. All bakes first.
            // deno-lint-ignore no-window
            await page.evaluate(() => window.__toyart!.generation.whenIdle());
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
