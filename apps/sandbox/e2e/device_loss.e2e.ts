/**
 * REN-29 Device Loss Recovery (M18 contract §9, §17): `__toyart.loseDevice()` on the sandbox
 * `hello` Level restores the scene without a reload: it resolves `{ restored: true }`, the Entity
 * count is unchanged, a capture after the restore is close to the one before (mean OKLab ΔE ≤
 * 0.02; only the idle bob of a few props moves), a page marker set before the loss is still there,
 * Ticks advanced during the recovery, and `renderer.deviceLosses` counts one. When
 * `loseDevice()` hits its 10 s timeout, the test waits for the restore up to 60 s from the call
 * and logs both times (M18 §9.4 implementation note); a failed assertion appends the page's
 * main-thread log (§17).
 *
 * M21: the same loss on the Look Target Level `lookMeadow` at `medium` (frozen render time, paused)
 * keeps the M21 render resources: after the restore the Texture Bakes are resident again (as many
 * as before), the Grass Field draws as many tiles, blades and cards, the Impostor species count is
 * unchanged and a `renderer.environment.weight` set before the loss carries over to the new
 * backend. `medium`, not `low`: the side-view camera stands farther from the Meadow's grass lip
 * than `low` plans grass (twice its 18 m blade range, M21 §12.2), so `low` draws no grass there;
 * `medium` draws it as cards.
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
import { explainedByMainThread, startMainThreadLog } from "./main_thread_log.ts";
import { automationState, openAutomationPage, perf, SANDBOX_URL, waitFrames } from "./perf_page.ts";
import { requireLevel } from "./look_levels.ts";
import { launchLookBrowser, openLookPage, settleLookPage } from "./look_page.ts";

/** Most mean OKLab ΔE between the captures before and after the restore (§17). */
const MAX_MEAN_DELTA_E = 0.02;

const webgpu = Deno.env.get("TOYART_E2E_WEBGPU") === "1";
const backend = webgpu ? "webgpu" : "webgl2";

/**
 * How long the test waits for the restore, counted from the `loseDevice()` call, ms (M18 §9.4
 * implementation note). §9.4's own 10 s timeout counts from the call too, and that time includes
 * the browser tearing down the lost WebGL2 context before it reports the loss. On a SwiftShader
 * runner that teardown blocks the page for 0.7–2 s, rarely 10 s or more.
 */
const RESTORE_BUDGET_MS = 60_000;

/** What {@link loseDeviceAndWait} returns. */
interface LossResult {
  /** True when the new backend drew its first Frame within {@link RESTORE_BUDGET_MS}. */
  readonly restored: boolean;
  /** `loseDevice()`'s own `ms`. */
  readonly ms: number;
  /** `loseDevice()` resolved `restored: false` after its 10 s timeout, and the test kept waiting. */
  readonly timedOut: boolean;
  /** Time from the call until `renderer.recovering` cleared, ms (NaN when it never did). */
  readonly restoredAfterMs: number;
  readonly tickAtLoss: number;
  readonly tickAtRestore: number;
}

/**
 * `__toyart.loseDevice()`; when it times out (`ms` > 0), keeps waiting until the loss is counted
 * (`game.renderer.deviceLosses` went up) and `recovering` cleared, up to
 * {@link RESTORE_BUDGET_MS} from the call. A failed recovery (TAE2018, TAE2019) keeps
 * `recovering` true, so it still ends with `restored: false`.
 */
function loseDeviceAndWait(page: Page): Promise<LossResult> {
  return page.evaluate(async (budgetMs) => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    type LossRenderer = { readonly recovering: boolean; readonly deviceLosses: number };
    const renderer = (globalThis as unknown as { game: { renderer: LossRenderer } }).game.renderer;
    const tickAtLoss = t.state().tick;
    const lossesBefore = renderer.deviceLosses;
    const calledAt = performance.now();
    const outcome = await t.loseDevice();
    const timedOut = !outcome.restored && outcome.ms > 0;
    let restored = outcome.restored;
    while (timedOut && !restored && performance.now() - calledAt < budgetMs) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      // `recovering` is false until the browser reports the loss, so the loss must be counted.
      restored = renderer.deviceLosses > lossesBefore && !renderer.recovering;
    }
    return {
      restored,
      ms: outcome.ms,
      timedOut,
      restoredAfterMs: restored ? performance.now() - calledAt : Number.NaN,
      tickAtLoss,
      tickAtRestore: t.state().tick,
    };
  }, RESTORE_BUDGET_MS);
}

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
        await startMainThreadLog(page);
        await waitFrames(page, 10);
        await page.evaluate(() => Object.assign(globalThis, { __deviceLossMarker: "kept" }));
        const before = await automationState(page);
        assertEquals(before.backend, backend);
        const imageBefore = await capture(page);

        const result = await explainedByMainThread(
          [{ page, label: "device loss" }],
          async () => {
            const loss = await loseDeviceAndWait(page);
            assertEquals(loss.restored, true, `loseDevice: ${JSON.stringify(loss)}`);
            return loss;
          },
        );
        assert(result.tickAtRestore > result.tickAtLoss, "Ticks advanced during the recovery");
        console.log(
          result.timedOut
            ? `loseDevice() timed out after ${result.ms.toFixed(0)} ms on this runner; ` +
              `the restore finished ${result.restoredAfterMs.toFixed(0)} ms after the call`
            : `restored after ${result.ms.toFixed(0)} ms`,
        );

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

/** The M21 Look Target Level the second test loses the device on, and its Quality. */
const LOOK_LEVEL = "lookMeadow";
const LOOK_QUALITY = "medium";
/** A non-default environment weight that must survive the loss. */
const CARRIED_ENVIRONMENT_WEIGHT = 0.5;

/** The M21 render resources the second test compares across the loss. */
interface M21Resources {
  readonly bakesResident: number;
  /** `renderer.grass.stats` without the benders: tiles, blades and cards drawn. */
  readonly grass: { readonly tiles: number; readonly blades: number; readonly cards: number };
  readonly impostorSpecies: number;
  readonly environmentWeight: number;
}

/** Waits until every Texture Bake is resident, then reads {@link M21Resources}. */
function m21Resources(page: Page): Promise<M21Resources> {
  return page.evaluate(async () => {
    type M21Renderer = {
      readonly bakes: { readonly stats: { resident: number }; whenIdle(): Promise<void> };
      readonly grass: { readonly stats: { tiles: number; blades: number; cards: number } };
      readonly impostors: { readonly stats: { species: number } };
      readonly environment: { weight: number };
    };
    const renderer = (globalThis as unknown as { game: { renderer: M21Renderer } }).game.renderer;
    await renderer.bakes.whenIdle();
    return {
      bakesResident: renderer.bakes.stats.resident,
      grass: {
        tiles: renderer.grass.stats.tiles,
        blades: renderer.grass.stats.blades,
        cards: renderer.grass.stats.cards,
      },
      impostorSpecies: renderer.impostors.stats.species,
      environmentWeight: renderer.environment.weight,
    };
  });
}

Deno.test({
  name:
    `REN-29, M21: a device loss on ${LOOK_LEVEL} keeps bakes, grass, impostors and the environment weight (${backend})`,
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await requireLevel(LOOK_LEVEL);
    const browser = await launchLookBrowser();
    try {
      const opened = await openLookPage(browser, LOOK_LEVEL, LOOK_QUALITY, {
        extra: { paused: "1" },
      });
      const page = opened.page;
      try {
        await startMainThreadLog(page);
        await page.evaluate((weight) => {
          const game = (globalThis as unknown as {
            game: { renderer: { environment: { weight: number } } };
          }).game;
          game.renderer.environment.weight = weight;
        }, CARRIED_ENVIRONMENT_WEIGHT);
        await waitFrames(page, 5);
        const before = await m21Resources(page);
        assert(before.bakesResident > 0, `Texture Bakes before the loss: ${before.bakesResident}`);
        assert(before.grass.tiles > 0, `grass before the loss: ${JSON.stringify(before.grass)}`);
        assertEquals(before.environmentWeight, CARRIED_ENVIRONMENT_WEIGHT);

        await explainedByMainThread([{ page, label: "device loss on a Look Target" }], async () => {
          const loss = await loseDeviceAndWait(page);
          assertEquals(loss.restored, true, `loseDevice: ${JSON.stringify(loss)}`);
        });
        await waitFrames(page, 10);
        await settleLookPage(page);
        await waitFrames(page, 5);
        const after = await m21Resources(page);
        console.log(
          `M21 resources before ${JSON.stringify(before)}, after ${JSON.stringify(after)}`,
        );
        assertEquals(after, before, "the M21 render resources after the restore");
        assertEquals((await perf(page)).deviceLosses, 1);
        assertEquals(opened.consoleErrors, []);
      } finally {
        await opened.close();
      }
    } finally {
      await browser.close();
    }
  },
});
