/**
 * Playwright e2e test of the demo (M02 contract §15.5, M03 contract §13.5, M04 §17.4, M05 §16.7,
 * §19.4) on WebGL2 with SwiftShader: open the demo production build with `?automation=1`, start
 * from the title Screen with Enter (keyboard only), wait until the skinned wind-up toy and the
 * wind-up mouse are drawn, run the scripted route of `demo_route.ts` through `window.__toyart`
 * (dash down a lane, three gears, the portal's `levelPortal` to `level.shelf-one`, a shelf gear),
 * check that Shelf 1 loaded with the Storybook look and the HUD parts counter counts the gears, open
 * the pause menu with Escape and check it with axe-core, switch the Quality Preset from low to
 * medium and back with the menu's Graphics stepper, switch the language to German with the
 * Language stepper (Resume reads "Weiter"), and check that nothing logged an error, a recompile
 * (TAE2013) or a missing palette slot (TAE4002). After the first playable Frame it also measures
 * the First Playable Set (`__toyart.loadReport()`) against the build's `dist/`, writes
 * `download-report-low.json` into the e2e report folder and checks the 3 MB download budget
 * (PERF-13, M22 §18, TAE9730); at the end it measures a second cold load at the desktop Quality
 * `high` (full asset variants) in a fresh browser context into `download-report.json`
 * (`download_loads.ts`).
 *
 * Needs the demo built with `VITE_TOYART_AUTOMATION=true` and served by `vite preview` from
 * `apps/demo` at `TOYART_E2E_DEMO_URL` (default http://localhost:4174); the e2e runner
 * (`apps/sandbox/e2e/serve_and_test.ts`) does both. Not matched by the `deno test` globs.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { chromium } from "playwright";
import type {} from "@toyart/engine"; // brings the Window.__toyart declaration
import { runAxe } from "./axe.ts";
import { DEMO_SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { type DemoRouteResult, runDemoRoute } from "./demo_route.ts";
import { recordDownloadReport } from "../../../tools/perf/download_budget.ts";
import { demoLoadUrl, downloadReportFile } from "./download_loads.ts";
import { e2eReportDir } from "../../sandbox/e2e/report_dir.ts";

/** Where the e2e runner serves the demo's production build. */
const baseUrl = Deno.env.get("TOYART_E2E_DEMO_URL") ?? "http://localhost:4174";
// The limits below wait on engine signals (ready, a load report, a finished Quality switch) and
// only guard against a hang (ADR 0136): the whole test takes about two minutes on CI.
/** How long the demo may take to become ready (Rapier and the renderer load in parallel). */
const READY_TIMEOUT_MS = 180_000;
/** How long a Quality switch may take on SwiftShader (it compiles every graph before showing it). */
const QUALITY_TIMEOUT_MS = 180_000;
/** How long the Tabletop's glTF models (the Player and the wind-up mouse) may take to load. */
const MODELS_TIMEOUT_MS = 180_000;
/** The demo's production build, which `vite preview` serves. */
const DEMO_DIST = new URL("../dist/", import.meta.url);
/** The axe-core rule tags of exit criterion 7 (M05 §19.2). */
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** A browser page: what {@link firstPlayablePaths} needs of Playwright's `Page`. */
type DemoPage = Awaited<ReturnType<Awaited<ReturnType<typeof chromium.launch>>["newPage"]>>;

/** `__toyart.loadReport().resources` of `page` once its first playable Frame was worked. */
async function firstPlayablePaths(page: DemoPage): Promise<string[]> {
  const loadReport = await page.waitForFunction(
    // deno-lint-ignore no-window
    () => window.__toyart?.loadReport() ?? null,
    undefined,
    { timeout: READY_TIMEOUT_MS },
  ).then((handle) => handle.jsonValue());
  return [...loadReport!.resources];
}

/** Measures `paths` against the build and writes `reportFile` into the e2e report folder. */
async function recordDemoDownload(paths: readonly string[], reportFile: string): Promise<void> {
  const reportDir = e2eReportDir();
  await Deno.mkdir(reportDir, { recursive: true });
  await recordDownloadReport({
    dist: DEMO_DIST,
    paths,
    app: "demo",
    reportPath: `${reportDir}/${reportFile}`,
  });
}

Deno.test({
  name:
    "demo: title, skinned toys, the route to Shelf 1, the HUD, the pause menu (axe, Quality, German) (WebGL2)",
  // Playwright keeps its connection and timers alive between calls.
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await chromium.launch({
      args: [...DEMO_SWIFTSHADER_FLAGS],
    });
    try {
      const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
      // SwiftShader on a CI runner can block the page for longer than the default 30 s while it
      // compiles a Level's shaders.
      page.setDefaultTimeout(120_000);
      const consoleErrors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") consoleErrors.push(m.text());
      });
      page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
      // quality=low: a fixed start, so the automatic step-down cannot switch in the middle, and a
      // cheap one: every route step renders a Frame, which costs far more on high in SwiftShader.
      await page.goto(demoLoadUrl(baseUrl, "low"));
      // The callback runs in the page, where `window` is the browser window.
      // deno-lint-ignore no-window
      await page.waitForFunction(() => window.__toyart?.state().ready === true, undefined, {
        timeout: READY_TIMEOUT_MS,
      }).catch((error) => {
        throw new Error(`The demo did not become ready: ${error}\n${consoleErrors.join("\n")}`);
      });

      // PERF-13: the First Playable Set of this load (the cache is cold in a fresh browser).
      await recordDemoDownload(await firstPlayablePaths(page), downloadReportFile("low"));

      // The title Screen was pushed before start(): it holds Ticks, Play has focus, the static
      // splash is gone. Enter (menuConfirm) presses Play.
      const ui = () =>
        // deno-lint-ignore no-window
        page.evaluate(() => window.__toyart!.ui());
      /** Waits until the focused Overlay item has this String Table key (a key press lands next Frame). */
      const focusedKey = (key: string) =>
        // deno-lint-ignore no-window
        page.waitForFunction((wanted) => window.__toyart!.ui().focused?.key === wanted, key);
      const title = await ui();
      assertEquals(title.screens, ["demo.title"]);
      assertEquals(title.focused?.id, "demo-play");
      assertEquals(await page.locator("#splash").count(), 0, "main.ts removed the splash");
      await page.keyboard.press("Enter");
      // deno-lint-ignore no-window
      await page.waitForFunction(() => window.__toyart!.ui().screens.length === 0);

      // The Tabletop draws two skinned models: the Player's wind-up toy and the wind-up mouse.
      await page.waitForFunction(
        // deno-lint-ignore no-window
        () => window.__toyart!.renderInfo().models.skinned >= 2,
        undefined,
        { timeout: MODELS_TIMEOUT_MS },
      );
      // deno-lint-ignore no-window
      const models = await page.evaluate(() => window.__toyart!.renderInfo().models);
      assertEquals(models.placeholders, 0, "no checker toy block: every model Asset loaded");

      // The route is self-contained, so it can run in the page from its source text.
      const result = await page.evaluate(
        `(${runDemoRoute.toString()})(window.__toyart)`,
      ) as DemoRouteResult;
      assertEquals(result.tabletopGearsAtStart, 6);
      assertEquals(result.tabletopGearsLeft, 3);
      assertEquals(result.levelAfterPortal, { current: "shelfOne", currentId: "level.shelf-one" });
      assertEquals(result.shelfGearsLeft, result.shelfGearsAtStart - 1);
      // deno-lint-ignore no-window
      const level = await page.evaluate(() => window.__toyart!.level());
      assertEquals([level.current, level.currentId], ["shelfOne", "level.shelf-one"]);

      // The HUD is HTML in the Overlay; the last step's Frame flushed it.
      assertEquals(await page.textContent("#parts-counter"), "4 parts of 14");
      // deno-lint-ignore no-window
      const style = await page.evaluate(() => window.__toyart!.style());
      assertEquals(style.base.blend, { storybook: 1 });

      // M21 §9.1: the loading screen stays up through Shelf 1's warm-up and blocks the Player's
      // input (the "blocked" context), so an Escape pressed before the Level is playable is not a
      // pause. The route's Ticks run while it warms up; wait for its load report and the screen.
      await page.waitForFunction(
        () =>
          // deno-lint-ignore no-window
          window.__toyart!.generation.loadReport()?.level === "shelfOne" &&
          document.querySelector("[data-toy-loading]") === null,
        undefined,
        { timeout: READY_TIMEOUT_MS },
      );

      // Escape opens the pause menu (Frames keep running while the route is paused); axe finds no
      // violation in it and decides every contrast check (exit criterion 7).
      await page.keyboard.press("Escape");
      // deno-lint-ignore no-window
      await page.waitForFunction(() => window.__toyart!.ui().screens.join() === "demo.pause");
      assertEquals((await ui()).focused?.id, "demo-resume");
      // Let the Screen's pop-in (opacity and scale) finish, so axe sees the final colours.
      await page.waitForFunction(() =>
        document.querySelector('[data-toy-screen="demo.pause"]')?.getAnimations()
          .every((animation) => animation.playState === "finished")
      );
      const axe = await runAxe(page, { include: "[data-toy-slot='modal']", tags: AXE_TAGS });
      assertEquals(axe.violations, []);
      // Every contrast check is decided, except the keycap labels drawn inside <toy-glyph> SVGs
      // over the keycap's own background, which axe cannot measure ("overlapped by another
      // element"): their colours are the UI Theme's text on panel, which the engine's theme tests
      // hold to 4.5:1.
      const undecidedContrast = axe.incomplete.filter((entry) => entry.id === "color-contrast")
        .flatMap((entry) => entry.targetsOutsideGlyphs);
      assertEquals(undecidedContrast, []);

      // Quality round trip with the Graphics stepper, keyboard only: low -> medium -> low.
      const shown = (setting: string) =>
        page.getAttribute(`[data-demo-setting="${setting}"] [role="slider"]`, "aria-valuetext");
      await page.keyboard.press("ArrowDown");
      await focusedKey("menu.quality");
      assertEquals(await shown("quality"), "Low", "?quality=low, no stored choice");
      for (const [key, level] of [["ArrowRight", "medium"], ["ArrowLeft", "low"]] as const) {
        await page.keyboard.press(key);
        await page.waitForFunction(
          (wanted) => {
            // deno-lint-ignore no-window
            const quality = window.__toyart!.quality();
            return quality.level === wanted && !quality.switching;
          },
          level,
          { timeout: QUALITY_TIMEOUT_MS },
        );
      }
      // deno-lint-ignore no-window
      const quality = await page.evaluate(() => window.__toyart!.quality());
      assertEquals([quality.level, quality.auto], ["low", false]);

      // German through the Language stepper: System language -> English -> Deutsch.
      await page.keyboard.press("ArrowDown");
      await focusedKey("menu.language");
      assertEquals(await shown("language"), "System language");
      for (const language of ["English", "Deutsch"]) {
        await page.keyboard.press("ArrowRight");
        await page.waitForFunction(
          (wanted) =>
            document.querySelector('[data-demo-setting="language"] [role="slider"]')
              ?.getAttribute("aria-valuetext") === wanted,
          language,
        );
      }
      assertEquals(await page.textContent("#demo-resume"), "Weiter");
      assertEquals((await ui()).locale, "de");
      // deno-lint-ignore no-window
      const errors = await page.evaluate(() => window.__toyart!.errors());
      assertEquals(errors.filter((entry) => entry.level === "error"), []);
      const flagged = errors.filter((entry) =>
        entry.code === "TAE2013" || entry.code === "TAE4002"
      );
      assertEquals(flagged, [], "no recompile outside a Quality switch, no missing palette slot");
      assertEquals(consoleErrors, []);
      assert(result.ticks > 0);
      await page.close();

      // PERF-13 at the desktop Quality: `low` loads the smaller `low` asset variants, so a second
      // cold load (a fresh context has an empty cache) at `high` measures the full-variant set.
      const desktop = await browser.newContext({ viewport: { width: 640, height: 360 } });
      try {
        const highPage = await desktop.newPage();
        highPage.setDefaultTimeout(120_000);
        await highPage.goto(demoLoadUrl(baseUrl, "high"));
        await recordDemoDownload(await firstPlayablePaths(highPage), downloadReportFile("high"));
      } finally {
        await desktop.close();
      }
    } finally {
      await browser.close();
    }
  },
});
