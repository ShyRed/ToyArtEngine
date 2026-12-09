/**
 * Grass bends around a walking Character (M21 contract §12.2, §20.1): on `lookGlade` at `high`
 * (frozen render time, paused simulation stepped by hand) the hero walks forward through the Grass
 * Field, then:
 *
 * 1. the hero moved, carries a `grassBender` (the engine adds one to every Character) and the grass
 *    renderer uploads at least one bender (`game.renderer.grass.stats.benders`);
 * 2. a crop of a capture around the hero's feet differs from the same crop with the bender's
 *    strength set to 0 (`__toyart.set`, a uniform change), so the bend is visible;
 * 3. no error, TAE2013 or TAE2023 was logged.
 *
 * Skipped with a note until stream T adds `lookGlade`. Runs in its own `grass-bend` CI shard (a cold
 * `lookGlade` open at `high` takes minutes on SwiftShader).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { base64ToBytes, type RgbaImage } from "../../../tools/visual/rgba_image.ts";
import { cropAround, meanAbsoluteDifference } from "./look_checks.ts";
import { levelAvailable, missingLevelNote } from "./look_levels.ts";
import { failingLogged, launchLookBrowser, openLookPage } from "./look_page.ts";

const LEVEL = "lookGlade";
/** Capture size and the crop around the feet, px. */
const CAPTURE = { width: 640, height: 360 } as const;
const FEET_CROP = { width: 96, height: 48 } as const;
/** Ticks the hero walks forward before the captures. */
const WALK_TICKS = 90;
/** Mean absolute RGB difference of the feet crop with and without the bender, at least (0..255). */
const MIN_BEND_DIFFERENCE = 0.5;

/** The hero's position, its grassBender and the uploaded bender count. */
function heroState(page: Page) {
  return page.evaluate(() => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    const [hero] = t.find({ name: "hero" });
    const transform = t.get(hero, "transform") as { position: { x: number; z: number } };
    const grass = (globalThis as unknown as {
      game: { renderer: { grass: { stats: { benders: number } } } };
    }).game.renderer.grass.stats;
    return {
      hero,
      x: transform.position.x,
      z: transform.position.z,
      bender: t.get(hero, "grassBender") as { radius: number; strength: number } | null,
      benders: grass.benders,
    };
  });
}

/** A capture and the hero's screen rectangle in it. */
async function captureFeet(page: Page, hero: number): Promise<RgbaImage> {
  const raw = await page.evaluate(async ({ hero, size }) => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    const pixels = await t.capturePixels({ ...size, deterministic: true });
    return { pixels, rect: t.screenRect(hero, size) };
  }, { hero, size: CAPTURE });
  assert(raw.rect !== null, "the hero is on screen");
  const image = {
    width: raw.pixels.width,
    height: raw.pixels.height,
    rgba: base64ToBytes(raw.pixels.rgba),
  };
  const feetY = raw.rect.y + raw.rect.height;
  return cropAround(
    image,
    raw.rect.x + raw.rect.width / 2,
    feetY,
    FEET_CROP.width,
    FEET_CROP.height,
  );
}

Deno.test({
  name: "M21 §12: grass bends around the walking hero on lookGlade",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    if (!await levelAvailable(LEVEL)) {
      console.log(missingLevelNote(LEVEL, "grass bend"));
      await t.step({ name: "walk through the Grass Field", ignore: true, fn: () => {} });
      return;
    }
    const browser = await launchLookBrowser();
    try {
      const opened = await openLookPage(browser, LEVEL, "high", { extra: { paused: "1" } });
      try {
        const page = opened.page;
        const before = await heroState(page);
        assert(before.bender !== null, "the hero has a grassBender");
        await page.evaluate((ticks) => {
          // deno-lint-ignore no-window
          const t = window.__toyart!;
          t.input.setAxis("move", { x: 0, y: 1 }, { ticks });
          t.step(ticks);
        }, WALK_TICKS);
        const after = await heroState(page);
        const moved = Math.hypot(after.x - before.x, after.z - before.z);
        assert(moved > 0.5, `the hero walked (${moved.toFixed(2)} m)`);
        assert(after.benders >= 1, `benders uploaded: ${after.benders}`);
        // deno-lint-ignore no-window
        await page.evaluate(() => window.__toyart!.step(1)); // same Ticks as the second capture
        const bent = await captureFeet(page, after.hero);
        await page.evaluate((hero) => {
          // deno-lint-ignore no-window
          const t = window.__toyart!;
          t.set(hero, "grassBender", { strength: 0 });
          t.step(1); // the next Frame's systems write the bender uniforms
        }, after.hero);
        const straight = await captureFeet(page, after.hero);
        const difference = meanAbsoluteDifference(bent, straight);
        console.log(`grass bend: feet crop differs by ${difference.toFixed(2)} (0..255)`);
        assert(difference >= MIN_BEND_DIFFERENCE, `bend visible: ${difference.toFixed(2)}`);
        assertEquals(await failingLogged(page), []);
      } finally {
        await opened.close();
      }
    } finally {
      await browser.close();
    }
  },
});
