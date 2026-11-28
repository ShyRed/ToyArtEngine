/**
 * Playwright e2e test of the demo (M02 contract §15.5) on WebGL2 with SwiftShader: open the demo
 * production build with `?automation=1`, run the scripted route of `demo_route.ts` through
 * `window.__toyart` (dash down a lane, three gears, the portal, a shelf gear), check that Shelf 1
 * loaded, the HUD counts the gears, and nothing logged an error.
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
import { type DemoRouteResult, runDemoRoute } from "./demo_route.ts";

/** Where the e2e runner serves the demo's production build. */
const baseUrl = Deno.env.get("TOYART_E2E_DEMO_URL") ?? "http://localhost:4174";
/** How long the demo may take to become ready (Rapier and the renderer load in parallel). */
const READY_TIMEOUT_MS = 60_000;

Deno.test({
  name: "demo: dash, three gears, the portal to Shelf 1 and a shelf gear (WebGL2)",
  // Playwright keeps its connection and timers alive between calls.
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await chromium.launch({
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      const consoleErrors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") consoleErrors.push(m.text());
      });
      page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
      await page.goto(`${baseUrl}/?renderer=webgl2&automation=1&seed=1`);
      // The callback runs in the page, where `window` is the browser window.
      // deno-lint-ignore no-window
      await page.waitForFunction(() => window.__toyart?.state().ready === true, undefined, {
        timeout: READY_TIMEOUT_MS,
      }).catch((error) => {
        throw new Error(`The demo did not become ready: ${error}\n${consoleErrors.join("\n")}`);
      });

      // The route is self-contained, so it can run in the page from its source text.
      const result = await page.evaluate(
        `(${runDemoRoute.toString()})(window.__toyart)`,
      ) as DemoRouteResult;
      assertEquals(result.tabletopGearsAtStart, 6);
      assertEquals(result.tabletopGearsLeft, 3);
      assertEquals(result.shelfLoaded, true);
      assertEquals(result.shelfGearsLeft, result.shelfGearsAtStart - 1);

      // The HUD is HTML over the canvas; frame phases ran with the last step.
      assertEquals(await page.textContent("#gear-counter"), "Gears 4 / 11");
      // deno-lint-ignore no-window
      const errors = await page.evaluate(() => window.__toyart!.errors());
      assertEquals(errors.filter((entry) => entry.level === "error"), []);
      assertEquals(consoleErrors, []);
      assert(result.ticks > 0);
    } finally {
      await browser.close();
    }
  },
});
