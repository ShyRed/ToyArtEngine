/**
 * The browser side of a QA-23 UI case (M22 contract §19.1, §19.3): the UI lives in the DOM
 * Overlay, not in the canvas, so a UI case is captured as a page screenshot at the case's
 * viewport instead of `capturePixels`. `visual.e2e.ts` calls {@link captureUiCase} for every case
 * with a `ui` object.
 *
 * 1. A fresh browser context per case (no Local Settings, no stored Workspace State) at the case's
 *    viewport; the mobile proxy is a touch device (coarse pointer) whose safe-area insets are
 *    {@link MOBILE_SAFE_AREA_INSETS}, injected before the page loads: through the emulated device
 *    (`Emulation.setSafeAreaInsetsOverride`), or, where the browser lacks that command, as the
 *    Overlay's `--toy-safe-*` values.
 * 2. `/?<caseQuery>` (`ui=1`, the locale, frozen render time), ready, settled.
 * 3. Text scale 2 through `__toyart.updateSettings`; the state through `__toyart.ui.openScreen`,
 *    or for `editor` `__toyart.editor.open()` and the case's Studio Theme (the palette command
 *    `editorToggleTheme` when the shell shows the other one).
 * 4. A settle of {@link UI_SETTLE_FRAMES} quiet worked Frames: the loading screen shows after
 *    0.2 s of real time (15 Frames at 60 fps; a SwiftShader Frame takes about a second), the HUD
 *    sample shows its fixed values at once, and the screenshot finishes CSS transitions. The settle
 *    asks the loop for each Frame: a paused Game, a still title backdrop and an idle Edit Mode work
 *    Frames slowly on purpose (30 fps, on request, 1 fps).
 * 5. The overflow probe (TAE9731), then, with the loop held still (`__toyart.ui.holdStill`), one
 *    screenshot with CSS animations finished, the caret hidden and the editor's live status cells
 *    masked ({@link LIVE_STATUS_CELLS}), between two `pendingWork()` snapshots (TAE9052 when work
 *    lands). One, not two as a scene case takes: nothing renders while the loop holds still, so a
 *    second screenshot repeated the first composition and cost 20 to 35 s under SwiftShader; the
 *    comparison with the baseline checks that the state repeats across runs.
 *
 * Not a test file.
 *
 * @module
 */

import type { Browser, BrowserContext, Page } from "playwright";
import { decodePng } from "../../../tools/visual/png_decode.ts";
import type { RgbaImage } from "../../../tools/visual/rgba_image.ts";
import {
  MOBILE_SAFE_AREA_INSETS,
  uiCaseViewport,
  type VisualCase,
  type VisualCaseUi,
  type VisualManifest,
} from "../../../tools/visual/visual_manifest.ts";
import type { VisualProbeReport } from "../../../tools/visual/visual_report.ts";
import { openSandbox } from "./sandbox_page.ts";
import { measureUnchanged, settlePage } from "./settle_page.ts";
import { runOverflowProbe } from "./ui_overflow_probe.ts";
import { caseQuery, caseReadyTimeoutMs } from "./visual_cases.ts";

/** Quiet worked Frames between opening a UI state and its capture (see the module doc). */
export const UI_SETTLE_FRAMES = 15;

/** The palette command that switches the Studio Theme (`@toyart/editor`, M22 §6.2). */
const TOGGLE_STUDIO_THEME = "editorToggleTheme";

/** What a UI case measured. */
export interface UiCaseCapture {
  /** The one capture: with the loop held still a second screenshot would repeat it (module doc). */
  readonly image: RgbaImage;
  readonly probe: VisualProbeReport;
  readonly render: {
    readonly backend: string;
    readonly adapter: string;
    readonly programs: number;
    readonly drawCalls: number;
  };
  readonly consoleErrors: readonly string[];
  /** Milliseconds of each step, for the `visual timing` log line and the shard weights. */
  readonly stepsMs: Readonly<Record<string, number>>;
  /** The page, still open: the caller reads its guard warnings, then closes the context. */
  readonly page: Page;
  readonly context: BrowserContext;
}

/** A fresh context for `ui` (the mobile proxy is a touch device). */
function uiContext(browser: Browser, ui: VisualCaseUi): Promise<BrowserContext> {
  const viewport = uiCaseViewport(ui);
  return browser.newContext(
    ui.mobile === true
      ? { viewport, deviceScaleFactor: 1, isMobile: true, hasTouch: true }
      : { viewport, deviceScaleFactor: 1 },
  );
}

/**
 * Gives the mobile proxy its safe-area insets before the page loads, as a phone has them from its
 * first layout: through the emulated device when the browser has the command, else as the
 * Overlay's `--toy-safe-*`. Insets added after load moved the touch menu button down without the
 * touch layer re-measuring it, so the top-right HUD slot started under the button. Returns how.
 */
async function injectSafeArea(page: Page, context: BrowserContext): Promise<"device" | "css"> {
  try {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { ...MOBILE_SAFE_AREA_INSETS },
    });
    return "device";
  } catch {
    const { top, right, bottom, left } = MOBILE_SAFE_AREA_INSETS;
    const css = `[data-toyart-overlay][data-toyart-overlay] { --toy-safe-top: ${top}px; ` +
      `--toy-safe-right: ${right}px; --toy-safe-bottom: ${bottom}px; --toy-safe-left: ${left}px; }`;
    await page.addInitScript((content: string) => {
      const style = document.createElement("style");
      style.textContent = content;
      document.documentElement.append(style);
    }, css);
    return "css";
  }
}

/** Opens the case's state on the ready page (step 3). */
async function openUiState(page: Page, ui: VisualCaseUi): Promise<void> {
  if (ui.textScale === 2) {
    await page.evaluate(() =>
      // deno-lint-ignore no-window
      window.__toyart!.updateSettings({ accessibility: { textScale: 2 } })
    );
  }
  if (ui.screen !== "editor") {
    // deno-lint-ignore no-window
    await page.evaluate((screen) => window.__toyart!.ui.openScreen(screen), ui.screen);
    return;
  }
  // deno-lint-ignore no-window
  await page.evaluate(() => window.__toyart!.editor.open());
  await page.locator("[data-toyart-editor]").first().waitFor();
  const wanted = ui.studio ?? "dark";
  const shown = await page.locator("[data-toyart-editor]").first().getAttribute(
    "data-toyart-studio",
  );
  if (shown !== wanted) {
    // deno-lint-ignore no-window
    await page.evaluate((id) => window.__toyart!.editor.run(id), TOGGLE_STUDIO_THEME);
    await page.locator(`[data-toyart-editor][data-toyart-studio="${wanted}"]`).first().waitFor();
  }
}

/**
 * The editor status bar cells that read live measurements (the Frame rate, the Room's round trip),
 * which change between two captures; the capture paints them over (`mask`).
 */
export const LIVE_STATUS_CELLS =
  '[data-toyart-editor] [data-status="fps"], [data-toyart-editor] [data-status="connection"]';

/** The colour of a masked cell (the Studio Theme's neutral grey, the same in every capture). */
const MASK_COLOR = "#808080";

/** A page screenshot as an image: CSS animations finished, the caret hidden, live cells masked. */
async function screenshot(page: Page): Promise<RgbaImage> {
  const png = await page.screenshot({
    type: "png",
    animations: "disabled",
    caret: "hide",
    mask: [page.locator(LIVE_STATUS_CELLS)],
    maskColor: MASK_COLOR,
  });
  return await decodePng(new Uint8Array(png));
}

/**
 * Steps 1–5 for one UI case; the caller closes `context` (after reading the page's guard
 * warnings). Throws when the case has no `ui` object.
 */
export async function captureUiCase(
  browser: Browser,
  manifest: VisualManifest,
  visualCase: VisualCase,
): Promise<UiCaseCapture> {
  const ui = visualCase.ui;
  if (ui === undefined) throw new Error(`${visualCase.id} is not a UI case`);
  const context = await uiContext(browser, ui);
  const stepsMs: Record<string, number> = {};
  let mark = performance.now();
  const step = (name: string) => {
    const now = performance.now();
    stepsMs[name] = Math.round(now - mark);
    mark = now;
  };
  try {
    const { page, consoleErrors } = await openSandbox(
      context,
      caseQuery(manifest, visualCase),
      uiCaseViewport(ui),
      {
        readyTimeoutMs: caseReadyTimeoutMs(visualCase),
        beforeLoad: ui.mobile === true
          ? async (page) => {
            const how = await injectSafeArea(page, context);
            console.log(`visual ${visualCase.id}: safe-area insets by ${how}`);
          }
          : undefined,
      },
    );
    step("openMs");
    await settlePage(page, { timeoutMs: caseReadyTimeoutMs(visualCase) });
    step("settleMs");
    await openUiState(page, ui);
    step("stateMs");
    await settlePage(page, {
      timeoutMs: caseReadyTimeoutMs(visualCase),
      quietFrames: UI_SETTLE_FRAMES,
    });
    step("framesMs");
    const probe = await runOverflowProbe(page, visualCase.id);
    step("probeMs");
    // The loop holds still while the page is captured: a screenshot then reuses the last Frame
    // instead of competing with new ones (a SwiftShader Frame takes about a second).
    // deno-lint-ignore no-window
    await page.evaluate(() => window.__toyart!.ui.holdStill(true));
    const { image, render } = await measureUnchanged(
      page,
      `visual ${visualCase.id}`,
      async () => {
        const image = await screenshot(page);
        // deno-lint-ignore no-window
        const render = await page.evaluate(() => window.__toyart!.renderInfo());
        return { image, render };
      },
    );
    step("capturesMs");
    return { image, probe, render, consoleErrors, stepsMs, page, context };
  } catch (error) {
    await context.close();
    throw error;
  }
}
