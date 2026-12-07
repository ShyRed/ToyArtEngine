/**
 * Playwright e2e test of the examples app (M16 contract §21) on WebGL2 with SwiftShader: the list
 * page shows one entry per example, and every example opened with `?example=<name>` becomes ready,
 * runs for a moment (its setup and lazy loads included) and logs no console error. The
 * default-screens example shows the engine's main menu.
 *
 * Needs the examples app built with `VITE_TOYART_AUTOMATION=true` and served by `vite preview` from
 * `apps/examples` at `TOYART_E2E_EXAMPLES_URL` (default http://localhost:4175); the e2e runner
 * (`apps/sandbox/e2e/serve_and_test.ts`) does both. CI runs it in its own shard, `examples`.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { chromium, type Page } from "playwright";
import type {} from "@toyart/engine"; // brings the Window.__toyart declaration
import { SWIFTSHADER_FLAGS } from "../../sandbox/e2e/browser_flags.ts";
import { EXAMPLES } from "../src/examples_list.ts";

/** Where the e2e runner serves the examples' production build. */
const baseUrl = Deno.env.get("TOYART_E2E_EXAMPLES_URL") ?? "http://localhost:4175";
/** How long a page may take to become ready (Rapier and the renderer load in parallel). */
const READY_TIMEOUT_MS = 60_000;
/** How long each example runs after it is ready (setup, Prefab and texture loads, a few Frames). */
const RUN_MS = 1_500;
/** The URL options of every page: a fixed, cheap start. */
const OPTIONS = "renderer=webgl2&automation=1&seed=1&quality=low";

/** Opens `query` and waits until the Game is ready; throws with the console errors otherwise. */
async function openReady(page: Page, query: string, errors: string[]): Promise<void> {
  await page.goto(`${baseUrl}/?${query}&${OPTIONS}`);
  // deno-lint-ignore no-window
  await page.waitForFunction(() => window.__toyart?.state().ready === true, undefined, {
    timeout: READY_TIMEOUT_MS,
  }).catch((error) => {
    throw new Error(`${query} did not become ready: ${error}\n${errors.join("\n")}`);
  });
}

Deno.test({
  name: "examples: the list and every example become ready without console errors (WebGL2)",
  // Playwright keeps its connection and timers alive between calls.
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
    try {
      const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
      page.setDefaultTimeout(120_000);
      const errors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));

      await openReady(page, "list=1", errors);
      // deno-lint-ignore no-window
      const listScreens = await page.evaluate(() => window.__toyart!.ui().screens);
      assertEquals(listScreens, ["examples.list"]);
      const entries = await page.locator('[data-toy-screen="examples.list"] button').count();
      assertEquals(entries, EXAMPLES.length, "one entry per example");

      const failures: string[] = [];
      if (errors.length > 0) failures.push(`list:\n  ${errors.join("\n  ")}`);
      for (const example of EXAMPLES) {
        errors.length = 0;
        await openReady(page, `example=${example.name}`, errors);
        await page.waitForTimeout(RUN_MS);
        if (example.name === "default-screens") {
          // deno-lint-ignore no-window
          const screens = await page.evaluate(() => window.__toyart!.ui().screens);
          if (screens[0] !== "engine.menu.main") failures.push(`default-screens: ${screens}`);
        }
        if (errors.length > 0) failures.push(`${example.name}:\n  ${errors.join("\n  ")}`);
      }
      assertEquals(failures, [], failures.join("\n"));
    } finally {
      await browser.close();
    }
  },
});
