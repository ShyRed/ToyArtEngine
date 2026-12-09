/**
 * Grass bends around a walking Character (M21 contract §12.2, §20.1): on `lookGlade` at `high`
 * (frozen render time, paused simulation stepped by hand) the hero walks forward through the Grass
 * Field, then:
 *
 * 1. the hero moved, carries a `grassBender` (the engine adds one to every Character) and the grass
 *    renderer uploads at least one bender (`game.renderer.grass.stats.benders`);
 * 2. a crop of a capture around the hero's feet differs from the same crop with the bender's
 *    strength set to 0 (`__toyart.set`, a uniform change), so the bend is visible. All captures
 *    are taken at the same Tick: between them only render Frames run (the bender uniform is
 *    written every Frame), so the hero's position and animation cannot cause the difference;
 * 3. with the strength restored, the crop matches the first one again (at most a quarter of the
 *    bend difference), so the difference is the bend and nothing else that moves;
 * 4. no error, TAE2013 or TAE2023 was logged.
 *
 * The packed bender position is internal to the grass renderer (`grass_benders_test.ts` checks
 * that it equals the Entity's position); here `benders` counts the uploaded ones. Runs in its own
 * `grass-bend` CI shard (a cold `lookGlade` open at `high` takes minutes on SwiftShader).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { base64ToBytes, type RgbaImage } from "../../../tools/visual/rgba_image.ts";
import { cropAround, meanAbsoluteDifference } from "./look_checks.ts";
import { requireLevel } from "./look_levels.ts";
import { failingLogged, launchLookBrowser, openLookPage } from "./look_page.ts";
import { waitFrames } from "./perf_page.ts";

const LEVEL = "lookGlade";
/** Capture size and the crop around the feet, px. */
const CAPTURE = { width: 640, height: 360 } as const;
const FEET_CROP = { width: 96, height: 48 } as const;
/** Ticks the hero walks forward before the captures. */
const WALK_TICKS = 90;
/** Mean absolute RGB difference of the feet crop with and without the bender, at least (0..255). */
const MIN_BEND_DIFFERENCE = 0.5;
/** Render Frames after a `grassBender` change, so the grass renderer uploaded it. */
const UPLOAD_FRAMES = 3;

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

/** The current Tick. */
function currentTick(page: Page): Promise<number> {
  // deno-lint-ignore no-window
  return page.evaluate(() => window.__toyart!.state().tick);
}

/** Sets the hero's bender strength and waits until the grass renderer uploaded it. */
async function setBenderStrength(page: Page, hero: number, strength: number): Promise<void> {
  await page.evaluate(({ hero, strength }) => {
    // deno-lint-ignore no-window
    window.__toyart!.set(hero, "grassBender", { strength });
  }, { hero, strength });
  await waitFrames(page, UPLOAD_FRAMES);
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
  async fn() {
    await requireLevel(LEVEL);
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
        const tick = await currentTick(page);
        await waitFrames(page, UPLOAD_FRAMES);
        const bent = await captureFeet(page, after.hero);
        // Only the uniform changes: no Tick runs between the captures (the page is paused).
        await setBenderStrength(page, after.hero, 0);
        const straight = await captureFeet(page, after.hero);
        await setBenderStrength(page, after.hero, after.bender!.strength);
        const rebent = await captureFeet(page, after.hero);
        assertEquals(await currentTick(page), tick, "every capture at the same Tick");
        const difference = meanAbsoluteDifference(bent, straight);
        const noise = meanAbsoluteDifference(bent, rebent);
        console.log(
          `grass bend: feet crop differs by ${difference.toFixed(2)} (0..255), ` +
            `${noise.toFixed(2)} with the bend restored`,
        );
        assert(difference >= MIN_BEND_DIFFERENCE, `bend visible: ${difference.toFixed(2)}`);
        assert(
          noise <= difference / 4,
          `restoring the bend restores the crop: ${noise.toFixed(2)} vs ${difference.toFixed(2)}`,
        );
        assertEquals(await failingLogged(page), []);
      } finally {
        await opened.close();
      }
    } finally {
      await browser.close();
    }
  },
});
