/**
 * REN-29 Device Loss Recovery (M18 contract §9, §17): `__toyart.loseDevice()` on the sandbox
 * `hello` Level restores the scene without a reload: it resolves `{ restored: true }`, the Entity
 * count is unchanged, a capture after the restore is close to the one before (mean OKLab ΔE ≤
 * 0.02; only the idle bob of a few props moves), a page marker set before the loss is still there,
 * Ticks advanced during the recovery, and `renderer.deviceLosses` counts one.
 *
 * WebGL2 (SwiftShader) in CI; `TOYART_E2E_WEBGPU=1` runs the same steps on WebGPU (headed real
 * GPU, as `hello.webgpu.e2e.ts`), recorded on the milestone page.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { chromium, type Page } from "playwright";
import { base64ToBytes, type RgbaImage } from "../../../tools/visual/rgba_image.ts";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { meanDeltaE } from "./image_metrics.ts";
import { automationState, openAutomationPage, perf, SANDBOX_URL, waitFrames } from "./perf_page.ts";

/** Most mean OKLab ΔE between the captures before and after the restore (§17). */
const MAX_MEAN_DELTA_E = 0.02;

const webgpu = Deno.env.get("TOYART_E2E_WEBGPU") === "1";
const backend = webgpu ? "webgpu" : "webgl2";

async function capture(page: Page): Promise<RgbaImage> {
  const raw = await page.evaluate(() =>
    // deno-lint-ignore no-window
    window.__toyart!.capturePixels({ width: 480, height: 270 })
  );
  return { width: raw.width, height: raw.height, rgba: base64ToBytes(raw.rgba) };
}

Deno.test({
  name: `REN-29: a simulated device loss restores the scene without a reload (${backend})`,
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = webgpu
      ? await chromium.launch({
        channel: Deno.env.get("TOYART_E2E_CHANNEL") ?? "chrome",
        headless: false,
        args: ["--enable-unsafe-webgpu"],
      })
      : await chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
    try {
      const opened = await openAutomationPage(
        browser,
        `${SANDBOX_URL}/?level=hello&renderer=${backend}&quality=low&automation=1&ui=0&seed=1`,
      );
      const page = opened.page;
      try {
        await waitFrames(page, 10);
        await page.evaluate(() => Object.assign(globalThis, { __deviceLossMarker: "kept" }));
        const before = await automationState(page);
        assertEquals(before.backend, backend);
        const imageBefore = await capture(page);

        const result = await page.evaluate(async () => {
          // deno-lint-ignore no-window
          const t = window.__toyart!;
          const tickAtLoss = t.state().tick;
          const outcome = await t.loseDevice();
          return { ...outcome, tickAtLoss, tickAtRestore: t.state().tick };
        });
        assertEquals(result.restored, true, `loseDevice: ${JSON.stringify(result)}`);
        assert(result.tickAtRestore > result.tickAtLoss, "Ticks advanced during the recovery");
        console.log(`restored after ${result.ms.toFixed(0)} ms`);

        await waitFrames(page, 10);
        const after = await automationState(page);
        assertEquals(after.entityCount, before.entityCount);
        assertEquals(after.backend, backend);
        const marker = await page.evaluate(() =>
          (globalThis as unknown as { __deviceLossMarker?: string }).__deviceLossMarker
        );
        assertEquals(marker, "kept", "no reload");
        assertEquals((await perf(page)).deviceLosses, 1);
        const deltaE = meanDeltaE(imageBefore, await capture(page));
        assert(deltaE <= MAX_MEAN_DELTA_E, `mean ΔE ${deltaE.toFixed(4)} > ${MAX_MEAN_DELTA_E}`);
        assertEquals(opened.consoleErrors, []);
      } finally {
        await opened.close();
      }
    } finally {
      await browser.close();
    }
  },
});
