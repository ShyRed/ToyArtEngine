/**
 * Bundled fonts (UI-20, M22 contract §4.4, §4.5, §21.1): the sandbox renders its UI in the
 * vendored fonts without any of them installed on the machine, and the font swap does not move
 * the layout.
 *
 * 1. A fresh context with the network cache disabled; an init script records `layout-shift`
 *    entries (without recent input) from navigation on.
 * 2. The sandbox (`ui=1`: the HUD shows text from the first Frame), ready, then `document.fonts.ready`
 *    and one more worked Frame: the cumulative layout shift is at most {@link MAX_LAYOUT_SHIFT}.
 * 3. The Overlay's computed `font-family` starts with the body family; with
 *    `accessibility.readableFont` on it starts with the readable family, and every Player role is
 *    loaded: `document.fonts.check` is true for its family and the family's faces came from
 *    same-origin `.woff2` files (not from the system).
 * 4. F1 opens the editor: the Studio roles (`ui`, `mono`) load and check true, and the editor
 *    root's computed `font-family` starts with the `ui` family.
 *
 * In the `capture-hello-quality` smoke shard (§21.2).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { launchDomBrowser } from "./sandbox_page.ts";
import { baseUrl, waitUntilReady } from "./hello_scenario.ts";
import { waitFrames } from "./perf_page.ts";
import { settlePage } from "./settle_page.ts";

/** The highest cumulative layout shift allowed from navigation to the fonts settled (§4.5). */
export const MAX_LAYOUT_SHIFT = 0.01;

/** The family of each font role (`FONT_FAMILIES` of `@toyart/ui`). */
const PLAYER_FAMILIES = ["Nunito", "Atkinson Hyperlegible Next"] as const;
const STUDIO_FAMILIES = ["Inter", "JetBrains Mono"] as const;

/** The page's view of one family: loaded per `document.fonts.check`, its same-origin WOFF2 files. */
interface FamilyState {
  readonly family: string;
  readonly checked: boolean;
  readonly loadedFaces: number;
  readonly woff2: number;
}

declare global {
  interface Window {
    /** The cumulative layout shift the init script records. */
    __layoutShift?: number;
  }
}

Deno.test({
  name: "UI-20: the vendored fonts render without being installed and shift no layout",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await launchDomBrowser();
    try {
      const context = await browser.newContext({
        viewport: { width: 960, height: 540 },
        deviceScaleFactor: 1,
      });
      await context.addInitScript(() => {
        // deno-lint-ignore no-window
        window.__layoutShift = 0;
        new PerformanceObserver((list) => {
          for (
            const entry of list.getEntries() as (PerformanceEntry & {
              value: number;
              hadRecentInput: boolean;
            })[]
          ) {
            // deno-lint-ignore no-window
            if (!entry.hadRecentInput) window.__layoutShift! += entry.value;
          }
        }).observe({ type: "layout-shift", buffered: true });
      });
      const page = await context.newPage();
      page.setDefaultTimeout(120_000);
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      const consoleErrors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") consoleErrors.push(m.text());
      });
      await page.goto(`${baseUrl}/?level=hello&automation=1&ui=1`);
      await waitUntilReady(page, consoleErrors);
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      await waitFrames(page, 1);
      // deno-lint-ignore no-window
      const shift = await page.evaluate(() => window.__layoutShift ?? 0);
      assert(shift <= MAX_LAYOUT_SHIFT, `cumulative layout shift ${shift} > ${MAX_LAYOUT_SHIFT}`);

      const overlayFont = () =>
        page.locator("[data-toyart-overlay]").first().evaluate((element) =>
          getComputedStyle(element).fontFamily
        );
      const bodyFont = await overlayFont();
      assert(/^"?Nunito/.test(bodyFont), `the Overlay's font-family is ${bodyFont}`);
      await page.evaluate(() =>
        // deno-lint-ignore no-window
        window.__toyart!.updateSettings({ accessibility: { readableFont: true } })
      );
      await settlePage(page);
      for (const state of await familyStates(page, PLAYER_FAMILIES)) checkFamily(state);
      const readableFont = await overlayFont();
      assert(
        /^"?Atkinson Hyperlegible Next/.test(readableFont),
        `the readable font-family is ${readableFont}`,
      );

      await page.keyboard.press("F1");
      await page.locator("[data-toyart-editor]").first().waitFor();
      await settlePage(page);
      for (const state of await familyStates(page, STUDIO_FAMILIES)) checkFamily(state);
      const editorFont = await page.locator("[data-toyart-editor]").first().evaluate((element) =>
        getComputedStyle(element).fontFamily
      );
      assert(/^"?Inter/.test(editorFont), `the editor's font-family is ${editorFont}`);
      assertEquals(consoleErrors, []);
    } finally {
      await browser.close();
    }
  },
});

/** One family must be loaded from the build's own WOFF2 files. */
function checkFamily(state: FamilyState): void {
  assert(state.checked, `document.fonts.check is false for ${state.family}`);
  assert(state.loadedFaces > 0, `no loaded FontFace of ${state.family}`);
  assert(state.woff2 > 0, `${state.family} came from no same-origin .woff2 file`);
}

/** The state of each family in the page (after its load). */
function familyStates(
  page: import("playwright").Page,
  families: readonly string[],
): Promise<FamilyState[]> {
  return page.evaluate(async (names) => {
    const results = [];
    for (const family of names) {
      await document.fonts.load(`16px "${family}"`, "Aa");
      const faces = [...document.fonts].filter((face) =>
        face.family.replaceAll('"', "") === family && face.status === "loaded"
      );
      const slug = family.toLowerCase().replaceAll(" ", "-");
      const woff2 = performance.getEntriesByType("resource").filter((entry) => {
        const url = new URL(entry.name);
        return url.origin === location.origin && url.pathname.endsWith(".woff2") &&
          url.pathname.toLowerCase().includes(slug);
      }).length;
      results.push({
        family,
        checked: document.fonts.check(`16px "${family}"`, "Aa"),
        loadedFaces: faces.length,
        woff2,
      });
    }
    return results;
  }, [...families]);
}
