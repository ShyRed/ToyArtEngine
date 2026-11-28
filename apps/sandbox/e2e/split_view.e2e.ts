/**
 * The split view milestone demo (M03 contract §13.2, §16.3) at
 * `?view=split&renderer=webgl2&automation=1`: three canvases render non-blank; `window.__toyart`
 * belongs to pane 3; moving the slider changes only pane 3's blend; "Animate 2 s" then 120 rendered
 * Frames: every pane's readout shows 0 node builds since the change.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { BrowserGame } from "@toyart/engine";
import {
  distinctColors,
  launchSwiftShader,
  openSandbox,
  renderFrames,
  screenshotImage,
} from "./sandbox_page.ts";

/** What main.ts exposes in split view (gated like window.__toyart). */
interface SplitViewGlobal {
  readonly splitView: { readonly games: readonly BrowserGame[] };
}

Deno.test({
  name: "split view: three panes render, the slider and the animation drive pane 3 only",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await launchSwiftShader();
    try {
      const { page, consoleErrors } = await openSandbox(
        browser,
        "view=split&quality=low&renderer=webgl2&automation=1",
        { width: 960, height: 330 },
      );
      await page.waitForFunction(
        () => {
          const split = (globalThis as unknown as Partial<SplitViewGlobal>).splitView;
          return split !== undefined && split.games.every((g) => g.renderer.backend !== "none");
        },
        undefined,
        { timeout: 60_000 },
      );
      await renderFrames(page, 60);

      const owner = await page.evaluate(() => {
        const { games } = (globalThis as unknown as SplitViewGlobal).splitView;
        // deno-lint-ignore no-window
        const t = window.__toyart!;
        return {
          isPane3: t === games[2].automation,
          blend: t.style().base.blend,
          backends: games.map((g) => g.renderer.backend),
        };
      });
      assertEquals(owner.isPane3, true, "window.__toyart belongs to pane 3");
      assertEquals(owner.blend, { diorama: 0.5, storybook: 0.5 });
      assertEquals(owner.backends, ["webgl2", "webgl2", "webgl2"]);
      for (const pane of [1, 2, 3]) {
        const image = await screenshotImage(page, `[data-split-pane="${pane}"] canvas`);
        assert(distinctColors(image) > 16, `pane ${pane} renders`);
      }

      await page.locator("[data-split-blend]").fill("0.8");
      const blends = await page.evaluate(() =>
        (globalThis as unknown as SplitViewGlobal).splitView.games.map((g) => ({
          ...g.style.base.blend,
        }))
      );
      assertEquals(blends[0], { diorama: 1 });
      assertEquals(blends[1], { storybook: 1 });
      assertAlmostEquals(blends[2].diorama, 0.2, 1e-9);
      assertAlmostEquals(blends[2].storybook, 0.8, 1e-9);

      await renderFrames(page, 30);
      await page.locator("[data-split-animate]").click();
      await renderFrames(page, 120);
      const since = await page.evaluate(() =>
        Array.from(
          document.querySelectorAll<HTMLElement>("[data-split-readout]"),
          (line) => Number(line.dataset.buildsSinceChange),
        )
      );
      assertEquals(since, [0, 0, 0], "node builds since Animate, per pane");
      assertEquals(consoleErrors, []);
    } finally {
      await browser.close();
    }
  },
});
