/**
 * Exit criterion 4, Quality Presets at runtime (M03 contract §8.4, §16.1, §16.3): on
 * `referenceDiorama`, cycle high → low → medium → high; each `setQuality` resolves; `low` has no AO
 * and no edge pass and keeps inverted-hull outlines for player, collectible and hazard;
 * `medium`/`high` have AO; captures stay non-blank; no TAE2013. Draw calls stay within the
 * manifest budgets (`high` ≤ 300, PERF-01; `low` ≤ 120, the mobile budget shape).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { readVisualManifest } from "../../../tools/visual/visual_manifest.ts";
import {
  capturePixels,
  distinctColors,
  launchSwiftShader,
  loggedCodes,
  openSandbox,
  renderFrames,
} from "./sandbox_page.ts";

const manifest = await readVisualManifest(new URL("../baselines/manifest.json", import.meta.url));

/** Switch, render a few Frames, and read what the renderer reports. */
async function switchTo(page: Page, level: "low" | "medium" | "high") {
  // deno-lint-ignore no-window
  await page.evaluate((l) => window.__toyart!.setQuality(l), level);
  await renderFrames(page, 3);
  return await page.evaluate(() => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    return { quality: t.quality(), info: t.renderInfo() };
  });
}

Deno.test({
  name: "Quality Presets switch at runtime: high → low → medium → high",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await launchSwiftShader();
    try {
      const { page, consoleErrors } = await openSandbox(
        browser,
        "level=referenceDiorama&quality=high&renderer=webgl2&automation=1",
        { width: 960, height: 540 },
      );
      await renderFrames(page, 3);
      // deno-lint-ignore no-window
      const start = await page.evaluate(() => window.__toyart!.quality());
      assertEquals(start.level, "high");
      for (const level of ["low", "medium", "high"] as const) {
        const { quality, info } = await switchTo(page, level);
        assertEquals([quality.level, quality.switching], [level, false]);
        assertEquals(info.quality, level);
        assertEquals(info.effects.outline, "hull");
        if (level === "low") {
          assertEquals([info.effects.ao, info.effects.edgePass], [false, false]);
          assertEquals([...info.effects.hullRoles].sort(), ["collectible", "hazard", "player"]);
          assert(
            info.drawCalls <= manifest.drawCallBudget.low,
            `low: ${info.drawCalls} draw calls > ${manifest.drawCallBudget.low}`,
          );
        } else {
          assertEquals(info.effects.ao, true, `${level} has AO`);
        }
        assertEquals(info.effects.edgePass, level === "high", `${level}: edge pass only on high`);
        if (level === "high") {
          assert(
            info.drawCalls <= manifest.drawCallBudget.high,
            `high: ${info.drawCalls} draw calls > ${manifest.drawCallBudget.high}`,
          );
        }
        const capture = await capturePixels(page, { width: 640, height: 360 });
        assert(distinctColors(capture) > 16, `blank capture on ${level}`);
      }
      assertEquals((await loggedCodes(page)).filter((code) => code === "TAE2013"), []);
      assertEquals(consoleErrors, []);
    } finally {
      await browser.close();
    }
  },
});
