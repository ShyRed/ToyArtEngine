/**
 * The Flash Limiter and `renderer.flash()` (A11Y-09; M18 contract §13.7): at most three onsets in
 * any 1 s window of real time, the 4th refused (`suppressed`), an extension of a visible flash is
 * no onset and never brightens it, intensity × `flashIntensityScale`, duration clamped.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { FLASH_LIMIT_PER_SECOND } from "../../flash.ts";
import { RendererFacade } from "../../renderer_facade.ts";
import { FlashLimiter } from "./flash_limiter.ts";
import { createScreenFlashState, flashAlphaAt, startFlash } from "./flash_overlay.ts";

Deno.test("flash limiter: the 4th onset within 1 s is refused; the window slides", () => {
  const limiter = new FlashLimiter();
  assertEquals(limiter.request(0, 100), "onset");
  assertEquals(limiter.request(300, 100), "onset");
  assertEquals(limiter.request(600, 100), "onset");
  assertEquals(limiter.request(900, 100), "refused");
  assertEquals(limiter.request(999, 50), "refused");
  assertEquals(limiter.request(1000, 100), "onset"); // the onset at 0 left the window
  assertEquals(limiter.onsetsWithin(1000), FLASH_LIMIT_PER_SECOND);
});

Deno.test("flash limiter: a request while a flash is visible extends it without an onset", () => {
  const limiter = new FlashLimiter();
  assertEquals(limiter.request(0, 150), "onset");
  for (let t = 100; t < 2000; t += 100) assertEquals(limiter.request(t, 150), "extend");
  assertEquals(limiter.onsetsWithin(1999), 0);
});

Deno.test("flash overlay: holds its peak for a third, fades linearly; an extension never brightens", () => {
  const state = createScreenFlashState();
  assertEquals(flashAlphaAt(state, 0), 0);
  startFlash(state, 0, 150, 0.6, "#FFFFFF");
  assertEquals(flashAlphaAt(state, 40), 0.6);
  assertAlmostEquals(flashAlphaAt(state, 100), 0.6 * 0.5, 1e-9);
  assertEquals(flashAlphaAt(state, 150), 0);
  let now = 0;
  const renderer = new RendererFacade("high", 1, () => now);
  assert(renderer.flash({ intensity: 1, durationS: 0.15 }));
  let previous = 1;
  for (now = 90; now < 1500; now += 90) {
    assert(renderer.flash({ intensity: 1, durationS: 0.15 }), "extensions are never refused");
    const alpha = flashAlphaAt(renderer.flashState, now);
    assert(alpha <= previous + 1e-12, `no rise at ${now} ms`);
    previous = alpha;
  }
});

Deno.test("renderer.flash: ten requests a second show three; stats count requests and suppressions", () => {
  let now = 0;
  const renderer = new RendererFacade("high", 1, () => now);
  const shown: boolean[] = [];
  for (let index = 0; index < 20; index++) {
    now = index * 100; // 10 per second, each 0.05 s long (gone before the next)
    shown.push(renderer.flash({ durationS: 0.05 }));
  }
  const perSecond = [shown.slice(0, 10), shown.slice(10, 20)].map((s) => s.filter(Boolean).length);
  assertEquals(perSecond, [3, 3]);
  assertEquals(renderer.flashStats.requested, 20);
  assertEquals(renderer.flashStats.suppressed, 14);
});

Deno.test("renderer.flash: intensity × flashIntensityScale, defaults and clamps", () => {
  let now = 0;
  const renderer = new RendererFacade("high", 1, () => now);
  renderer.flash();
  assertEquals(renderer.flashState.peak, 0.6);
  assertEquals(renderer.flashState.endMs - now, 150);
  assertEquals(renderer.flashState.color, "#FFFFFF");
  now = 2000;
  renderer.accessibility.flashIntensityScale = 0.5; // reduce flashing
  renderer.flash({ intensity: 2, durationS: 9, color: "sun" });
  assertEquals(renderer.flashState.peak, 0.5);
  assertEquals(renderer.flashState.endMs - now, 1000);
  assertEquals(renderer.flashState.color, "sun");
  now = 4000;
  renderer.flash({ durationS: 0 });
  assertEquals(renderer.flashState.endMs - now, 50);
});
