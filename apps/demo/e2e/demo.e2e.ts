/**
 * Playwright e2e test of the demo (M02 contract §15.5, M03 contract §13.5, M04 §17.4) on WebGL2
 * with SwiftShader: open the demo production build with `?automation=1`, wait until the skinned
 * wind-up toy and the wind-up mouse are drawn, run the scripted route of `demo_route.ts` through
 * `window.__toyart` (dash down a lane, three gears, the portal's `levelPortal` to
 * `level.shelf-one`, a shelf gear), check that Shelf 1 loaded with the Storybook look and the HUD
 * counts the gears, switch the Quality Preset from low to high and back through the HUD menu, and
 * check that nothing logged an error, a recompile (TAE2013) or a missing palette slot (TAE4002).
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
import { DEMO_SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { type DemoRouteResult, runDemoRoute } from "./demo_route.ts";

/** Where the e2e runner serves the demo's production build. */
const baseUrl = Deno.env.get("TOYART_E2E_DEMO_URL") ?? "http://localhost:4174";
/** How long the demo may take to become ready (Rapier and the renderer load in parallel). */
const READY_TIMEOUT_MS = 60_000;
/** How long a Quality switch may take on SwiftShader (it compiles every graph before showing it). */
const QUALITY_TIMEOUT_MS = 60_000;
/** How long the Tabletop's glTF models (the Player and the wind-up mouse) may take to load. */
const MODELS_TIMEOUT_MS = 60_000;

Deno.test({
  name:
    "demo: skinned toys, dash, three gears, the portal to Shelf 1, a shelf gear, Quality low, high, low (WebGL2)",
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
      await page.goto(`${baseUrl}/?renderer=webgl2&automation=1&seed=1&quality=low`);
      // The callback runs in the page, where `window` is the browser window.
      // deno-lint-ignore no-window
      await page.waitForFunction(() => window.__toyart?.state().ready === true, undefined, {
        timeout: READY_TIMEOUT_MS,
      }).catch((error) => {
        throw new Error(`The demo did not become ready: ${error}\n${consoleErrors.join("\n")}`);
      });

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

      // The HUD is HTML over the canvas; frame phases ran with the last step.
      assertEquals(await page.textContent("#gear-counter"), "Gears 4 / 11");
      // deno-lint-ignore no-window
      const style = await page.evaluate(() => window.__toyart!.style());
      assertEquals(style.base.blend, { storybook: 1 });

      // Quality round trip through the HUD menu (Frames keep running while the route is paused).
      assertEquals(await page.inputValue("#quality-menu"), "low");
      for (const level of ["high", "low"] as const) {
        await page.selectOption("#quality-menu", level);
        await page.waitForFunction(
          (wanted) => {
            // deno-lint-ignore no-window
            const quality = window.__toyart!.quality();
            const menu = document.querySelector<HTMLSelectElement>("#quality-menu");
            return quality.level === wanted && !quality.switching && menu?.disabled === false;
          },
          level,
          { timeout: QUALITY_TIMEOUT_MS },
        );
        assertEquals(await page.inputValue("#quality-menu"), level);
      }
      // deno-lint-ignore no-window
      const quality = await page.evaluate(() => window.__toyart!.quality());
      assertEquals([quality.level, quality.auto], ["low", false]);
      // deno-lint-ignore no-window
      const errors = await page.evaluate(() => window.__toyart!.errors());
      assertEquals(errors.filter((entry) => entry.level === "error"), []);
      const flagged = errors.filter((entry) =>
        entry.code === "TAE2013" || entry.code === "TAE4002"
      );
      assertEquals(flagged, [], "no recompile outside a Quality switch, no missing palette slot");
      assertEquals(consoleErrors, []);
      assert(result.ticks > 0);
    } finally {
      await browser.close();
    }
  },
});
