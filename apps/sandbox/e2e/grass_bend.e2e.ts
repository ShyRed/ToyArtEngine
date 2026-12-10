/**
 * Grass bends around a walking Character (M21 contract §12.2, §20.1): on `lookGlade` at `high`
 * (frozen render time, paused simulation stepped by hand) the hero walks sideways off the
 * stepping-stone path into full grass, then:
 *
 * 1. the hero moved off the path, carries a `grassBender` (the engine adds one to every Character)
 *    and the grass renderer uploads at least one bender (`game.renderer.grass.stats.benders`);
 * 2. once the render settled, a crop of a capture just above the hero's feet differs from the same
 *    crop with the bender's strength set to 0 (`__toyart.set`, a uniform change), so the bend is
 *    visible. All captures are taken at the same Tick: between them only render Frames run (the
 *    bender uniform is written every Frame), so the hero's position and animation cannot cause the
 *    difference;
 * 3. with the strength restored, the crop matches the first one again (at most a quarter of the
 *    bend difference), so the difference is the bend and nothing else that moves;
 * 4. no error, TAE2013 or TAE2023 was logged.
 *
 * Why sideways: the stones of the path stand in density holes of the field (no blades), so a hero
 * walking forward along the path bends almost nothing. Why above the feet: the hero's screen
 * rectangle ends at the front of the bend's 0.5 m circle, and the bent blades rise above their
 * roots, so the bend shows in the band between the feet and the knees. Why the settle: after the
 * walk the camera sees new things whose pipelines compile over the next Frames (WebGL2 skips a
 * draw until its program is linked), and a capture taken meanwhile differs from a later one.
 *
 * The packed bender position is internal to the grass renderer (`grass_benders_test.ts` checks
 * that it equals the Entity's position); here `benders` counts the uploaded ones. Runs in its own
 * `grass-bend` CI shard (a cold `lookGlade` open at `high` and three deterministic captures take
 * minutes on SwiftShader).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { base64ToBytes, type RgbaImage } from "../../../tools/visual/rgba_image.ts";
import { cropAround, meanAbsoluteDifference } from "./look_checks.ts";
import { requireLevel } from "./look_levels.ts";
import { failingLogged, launchLookBrowser, openWarmLookPage } from "./look_page.ts";
import { waitFrames } from "./perf_page.ts";

const LEVEL = "lookGlade";
/** Capture size and the crop just above the feet, px. */
const CAPTURE = { width: 640, height: 360 } as const;
const FEET_CROP = { width: 64, height: 32 } as const;
/** Ticks the hero walks, and the direction: left, off the path (x −1 to 1) into full grass. */
const WALK_TICKS = 90;
const WALK_DIRECTION = { x: -1, y: 0 } as const;
/** The path's half width, m: the hero must end farther from x = 0 than this. */
const PATH_HALF_WIDTH_M = 2;
/** Mean absolute RGB difference of the feet crop with and without the bender, at least (0..255). */
const MIN_BEND_DIFFERENCE = 0.5;
/** Render Frames after a `grassBender` change, so the grass renderer uploaded it. */
const UPLOAD_FRAMES = 3;
/** Frames in a row without a new program, pipeline or draw call before the render counts settled. */
const SETTLED_FRAMES = 3;
/** Frames to wait for that at most. */
const SETTLE_LIMIT_FRAMES = 120;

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

/** Programs, pipelines and draw calls of the last Frame, joined into one key. */
function renderCounters(page: Page): Promise<string> {
  return page.evaluate(() => {
    // deno-lint-ignore no-window
    const info = window.__toyart!.renderInfo();
    return `${info.programs}/${info.pipelinesCreated}/${info.drawCalls}`;
  });
}

/**
 * Waits until {@link SETTLED_FRAMES} Frames in a row create no program or pipeline and draw the
 * same number of calls, so every pipeline the view needs is linked and drawn.
 */
async function waitRenderSettled(page: Page): Promise<void> {
  let last = await renderCounters(page);
  let unchanged = 0;
  for (let frame = 0; frame < SETTLE_LIMIT_FRAMES; frame++) {
    await waitFrames(page, 1);
    const counters = await renderCounters(page);
    unchanged = counters === last ? unchanged + 1 : 0;
    last = counters;
    if (unchanged >= SETTLED_FRAMES) return;
  }
  throw new Error(`the render did not settle in ${SETTLE_LIMIT_FRAMES} Frames (${last})`);
}

/** Sets the hero's bender strength and waits until the grass renderer uploaded it. */
async function setBenderStrength(page: Page, hero: number, strength: number): Promise<void> {
  await page.evaluate(({ hero, strength }) => {
    // deno-lint-ignore no-window
    window.__toyart!.set(hero, "grassBender", { strength });
  }, { hero, strength });
  await waitFrames(page, UPLOAD_FRAMES);
}

/** A deterministic capture cropped to the band just above the hero's feet. */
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
    feetY - FEET_CROP.height / 2,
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
      const opened = await openWarmLookPage(browser, LEVEL, "high", { extra: { paused: "1" } });
      try {
        const page = opened.page;
        const before = await heroState(page);
        assert(before.bender !== null, "the hero has a grassBender");
        await page.evaluate(({ ticks, direction }) => {
          // deno-lint-ignore no-window
          const t = window.__toyart!;
          t.input.setAxis("move", direction, { ticks });
          t.step(ticks);
        }, { ticks: WALK_TICKS, direction: WALK_DIRECTION });
        const after = await heroState(page);
        const moved = Math.hypot(after.x - before.x, after.z - before.z);
        assert(moved > 0.5, `the hero walked (${moved.toFixed(2)} m)`);
        assert(
          Math.abs(after.x) > PATH_HALF_WIDTH_M,
          `the hero left the stepping-stone path (x ${after.x.toFixed(2)})`,
        );
        assert(after.benders >= 1, `benders uploaded: ${after.benders}`);
        const tick = await currentTick(page);
        await waitRenderSettled(page);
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
