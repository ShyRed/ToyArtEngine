/**
 * The M14 audio e2e test (contract §19.1; own CI shard `audio`): the built sandbox's sound garden
 * (`?level=soundGarden`) in SwiftShader Chromium launched with
 * `--autoplay-policy=user-gesture-required`. One page, in order:
 *
 * 1. Lifecycle (row 1): before any input `audio.state()` is "locked" and no `AudioContext` exists
 *    (an init script counts constructions); after a click it is "running" with one context; an
 *    emulated `visibilitychange` to hidden gives "suspended" (and the context's own state is
 *    "suspended"); visible again gives "running".
 * 2. Presets (row 3): every shipped SFX Preset rendered offline in the worklet with seed 7 twice
 *    gives equal hashes, equal to the Deno render in `sfx_preset_hashes.json`.
 * 3. Ducking (row 4): `measureDucking()` lowers the music by 6 ± 0.5 dB.
 * 4. Mono (row 6): a hard-left source renders `max |L − R|` below 1e-6 with mono on and above 0.1
 *    with it off.
 * 5. Impacts (row 5): the felt, wood and plastic toys dropped from 1 m and from 3 m play
 *    `sfx.feltThump`, `sfx.woodClack` and `sfx.plasticClick` at their Entity, each 3 m drop louder
 *    than its 1 m drop.
 * 6. Captions (row 6): with `captions` on, the captioned squeak shows a subtitle line with the
 *    English text; with `soundCues` on, a spatial captioned squeak 6 m behind the Player shows a
 *    sound cue indicator rotated within 20° of 180°. "Behind" is +z: the sound garden's follow
 *    camera sits at yaw 0 on the +z side of the Player and reads no look input, so the Listener
 *    faces −z.
 *
 * The heap row lives in `audio_heap.e2e.ts`.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import {
  type AudioPageGlobals,
  audioState,
  launchAudioBrowser,
  loudestPlay,
  newPlays,
  openSoundGarden,
  recentPlays,
  unlockAudio,
  waitForAudioState,
} from "./audio_page.ts";
import { readSfxPresetHashes, SFX_FIXTURE_SEED } from "./sfx_preset_hashes.ts";
import { DROP_TOY_NAMES } from "../src/levels/sound_garden.ts";

/** The Surface sound of each pedestal toy, in `DROP_TOY_NAMES` order (felt, wood, plastic). */
const SURFACE_SOUNDS = ["sfx.feltThump", "sfx.woodClack", "sfx.plasticClick"] as const;
/** The squeaky toy's caption key and its English text. */
const SQUEAK_CAPTION = "sandbox.captions.squeak";
const SQUEAK_TEXT_EN = "Squeaky toy squeaks";
/** Largest angle between the cue arrow and straight down (behind), degrees. */
const CUE_TOLERANCE_DEG = 20;

/** Flips the faked visibility and dispatches `visibilitychange`. */
async function setHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((value) => {
    (globalThis as unknown as AudioPageGlobals).__audioProbe.hidden = value;
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

/** Step 1. */
async function lifecycle(page: Page): Promise<void> {
  assertEquals(await audioState(page), "locked");
  const created = () =>
    page.evaluate(() => (globalThis as unknown as AudioPageGlobals).__audioProbe.created);
  assertEquals(await created(), 0, "no AudioContext before the first gesture");
  await unlockAudio(page);
  assertEquals(await created(), 1, "one AudioContext after the click");
  const contextState = () =>
    page.evaluate(() =>
      (globalThis as unknown as AudioPageGlobals).__audioProbe.contexts[0].state as string
    );
  await setHidden(page, true);
  await waitForAudioState(page, "suspended");
  assertEquals(await contextState(), "suspended");
  await setHidden(page, false);
  await waitForAudioState(page, "running");
  assertEquals(await contextState(), "running");
  assertEquals(await created(), 1, "resuming creates no second context");
}

/** Step 2. */
async function presets(page: Page): Promise<void> {
  const fixture = await readSfxPresetHashes();
  const names = Object.keys(fixture.presets);
  const rendered = await page.evaluate(async ([list, seed]) => {
    const audio = (globalThis as unknown as AudioPageGlobals).__toyart!.audio;
    const out: Record<
      string,
      { first: string; second: string; length: number; paths: [string, string] }
    > = {};
    for (const name of list) {
      const first = await audio.renderPreset(name, seed);
      const second = await audio.renderPreset(name, seed);
      out[name] = {
        first: first.hash,
        second: second.hash,
        length: first.length,
        paths: [first.path, second.path],
      };
    }
    return out;
  }, [names, SFX_FIXTURE_SEED] as const);
  for (const name of names) {
    const { first, second, length, paths } = rendered[name];
    // The main-thread fallback runs the same renderSfx as the fixture, so equal hashes alone
    // would pass with a broken worklet asset; the path proves the worklet rendered both.
    assertEquals(paths, ["worklet", "worklet"], `${name}: rendered off the worklet`);
    assertEquals(first, second, `${name}: two worklet renders differ`);
    assertEquals(
      { hash: first, length },
      fixture.presets[name],
      `${name}: worklet render differs from Deno's renderSfx`,
    );
  }
}

/** Step 3. */
async function ducking(page: Page): Promise<void> {
  const { quietDb, duckedDb } = await page.evaluate(() =>
    (globalThis as unknown as AudioPageGlobals).__toyart!.audio.measureDucking()
  );
  console.log(`audio: ducking quiet ${quietDb.toFixed(2)} dB, ducked ${duckedDb.toFixed(2)} dB`);
  assertAlmostEquals(quietDb - duckedDb, 6, 0.5);
}

/** Step 4. */
async function mono(page: Page): Promise<void> {
  const [on, off] = await page.evaluate(async () => {
    const audio = (globalThis as unknown as AudioPageGlobals).__toyart!.audio;
    return [await audio.measureMono(true), await audio.measureMono(false)];
  });
  assert(on < 1e-6, `mono on: max |L − R| = ${on}`);
  assert(off > 0.1, `mono off: max |L − R| = ${off}`);
}

/** Drops the pedestal toys from `heightM` and returns the loudest Surface play of each toy. */
async function dropAndListen(page: Page, toys: readonly number[], heightM: number) {
  const before = await recentPlays(page);
  const drops = await page.evaluate((height) => {
    const garden = (globalThis as unknown as AudioPageGlobals).game!.world.resource("soundGarden");
    const count = garden.drops;
    garden.requestDrop(height);
    return count;
  }, heightM);
  await page.waitForFunction(
    (count) =>
      (globalThis as unknown as AudioPageGlobals).game!.world.resource("soundGarden").drops >
        count,
    drops,
  );
  const deadline = Date.now() + 20_000;
  for (;;) {
    const plays = newPlays(before, await recentPlays(page));
    const loudest = toys.map((toy, i) => loudestPlay(plays, SURFACE_SOUNDS[i], toy));
    if (loudest.every((play) => play !== null)) {
      await page.waitForTimeout(1_000); // bounces after the first hit
      const settled = newPlays(before, await recentPlays(page));
      return toys.map((toy, i) => loudestPlay(settled, SURFACE_SOUNDS[i], toy)!);
    }
    if (Date.now() > deadline) {
      throw new Error(`a ${heightM} m drop played only ${JSON.stringify(plays)}`);
    }
    await page.waitForTimeout(250);
  }
}

/** Step 5. */
async function impacts(page: Page): Promise<void> {
  const toys = await page.evaluate((names) => {
    const toyart = (globalThis as unknown as AudioPageGlobals).__toyart!;
    return names.map((name) => toyart.find({ name })[0]);
  }, [...DROP_TOY_NAMES]);
  assertEquals(toys.length, 3);
  assert(toys.every((id) => typeof id === "number"), `toys ${JSON.stringify(toys)}`);
  // Render the Surface variants first, so no first hit waits past the late-play window.
  await page.evaluate(
    (sounds) => (globalThis as unknown as AudioPageGlobals).game!.audio.preload(sounds),
    [...SURFACE_SOUNDS],
  );
  const low = await dropAndListen(page, toys, 1);
  const high = await dropAndListen(page, toys, 3);
  console.log(`audio: 1 m drops ${JSON.stringify(low)}, 3 m drops ${JSON.stringify(high)}`);
  for (let i = 0; i < 3; i++) {
    assertEquals(low[i].key, SURFACE_SOUNDS[i]);
    assert(
      high[i].volumeDb > low[i].volumeDb,
      `${DROP_TOY_NAMES[i]}: 3 m ${high[i].volumeDb} dB is not louder than 1 m ${
        low[i].volumeDb
      } dB`,
    );
  }
}

/** The visible sound cue indicators' angles, degrees. */
function cueAngles(page: Page): Promise<number[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".toy-sound-cue:not([hidden])")].map((cue) =>
      Number.parseFloat(cue.style.getPropertyValue("--toy-cue-angle"))
    )
  );
}

/** Step 6. */
async function captions(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const game = (globalThis as unknown as AudioPageGlobals).game!;
    game.settings.update({ accessibility: { captions: true, soundCues: true } });
    await game.audio.preload(["sfx.squeak"]);
  });
  await page.evaluate(
    (caption) =>
      (globalThis as unknown as AudioPageGlobals).__toyart!.audio.play("sfx.squeak", { caption }),
    SQUEAK_CAPTION,
  );
  await page.waitForFunction(
    (text) =>
      [...document.querySelectorAll(".toy-subtitles .toy-subtitles__line:not([hidden])")]
        .some((line) => line.textContent?.includes(text) === true),
    SQUEAK_TEXT_EN,
    { timeout: 10_000 },
  );

  const behind = await page.evaluate(() => {
    const toyart = (globalThis as unknown as AudioPageGlobals).__toyart!;
    const [player] = toyart.find({ with: ["playerInput", "audioListener", "transform"] });
    const { position } = toyart.get(player, "transform") as {
      position: { x: number; y: number; z: number };
    };
    return { x: position.x, y: position.y, z: position.z + 6 };
  });
  const id = await page.evaluate(
    ([position, caption]) =>
      (globalThis as unknown as AudioPageGlobals).__toyart!.audio.play("sfx.squeak", {
        position,
        caption,
        indicate: true,
      }),
    [behind, SQUEAK_CAPTION] as const,
  );
  assert(id !== 0, "the spatial squeak played");
  const near180 = (angle: number) => Math.abs(((angle % 360) + 360) % 360 - 180);
  try {
    await page.waitForFunction(
      (tolerance) =>
        [...document.querySelectorAll<HTMLElement>(".toy-sound-cue:not([hidden])")].some((cue) => {
          const angle = Number.parseFloat(cue.style.getPropertyValue("--toy-cue-angle"));
          return Math.abs((((angle % 360) + 360) % 360) - 180) <= tolerance;
        }),
      CUE_TOLERANCE_DEG,
      { timeout: 10_000 },
    );
  } catch (error) {
    const angles = await cueAngles(page);
    throw new Error(
      `no sound cue within ${CUE_TOLERANCE_DEG}° of 180° (visible angles ${
        JSON.stringify(angles)
      }; off by ${JSON.stringify(angles.map(near180))}): ${error}`,
    );
  }
}

Deno.test({
  name:
    "audio: gesture unlock and visibility, preset renders, ducking, mono, impacts, captions and sound cues",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const browser = await launchAudioBrowser();
    try {
      const { page, consoleErrors, workletWarnings } = await openSoundGarden(browser);
      await t.step("starts on the first gesture and suspends while hidden", () => lifecycle(page));
      await t.step("worklet renders equal Deno's renderSfx", () => presets(page));
      await t.step("a voice ducks the music by 6 dB", () => ducking(page));
      await t.step("mono sums the channels", () => mono(page));
      await t.step(
        "felt, wood and plastic drops sound distinct and scale with force",
        () => impacts(page),
      );
      await t.step(
        "captions show subtitles and cue indicators point at sounds",
        () => captions(page),
      );
      assertEquals(consoleErrors, [], "console errors");
      assertEquals(workletWarnings, [], "TAE9808: the AudioWorklet fell back to the main thread");
    } finally {
      await browser.close();
    }
  },
});
