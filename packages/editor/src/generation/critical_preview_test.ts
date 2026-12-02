/**
 * The live preview (M12 §14): one call per 100 ms while dragging (latest value trailing), nothing
 * for cosmetic-only changes, `criticalPreview(null)` on a return to the document's setting
 * (Revert, Undo), and no call when a Save makes the document match.
 */

import { assertEquals } from "@std/assert";
import { createRecipeLibrary } from "@toyart/procgen";
import { SHIPPED_RECIPES } from "@toyart/procgen/generators";
import { createCriticalPreviewFollower } from "./critical_preview.ts";
import type { LevelRecipeSetting } from "./level_recipe_setting.ts";
import {
  createThrottle,
  CRITICAL_PREVIEW_INTERVAL_MS,
  type ThrottleTimers,
} from "./preview_throttle.ts";
import { YARD_RECIPE } from "./testdata/generation_fixtures.ts";

/** A manual clock: `advance(ms)` runs the timers that fall due. */
function manualTimers(): ThrottleTimers & { advance(ms: number): void } {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { readonly at: number; readonly callback: () => void }>();
  return {
    now: () => now,
    setTimeout(callback, delayMs) {
      const id = next++;
      timers.set(id, { at: now + delayMs, callback });
      return id;
    },
    clearTimeout(handle) {
      timers.delete(handle as number);
    },
    advance(ms) {
      now += ms;
      for (const [id, timer] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
        if (timer.at > now) continue;
        timers.delete(id);
        timer.callback();
      }
    },
  };
}

const library = createRecipeLibrary([...SHIPPED_RECIPES, YARD_RECIPE]);
const saved: LevelRecipeSetting = { name: "yard.test", seed: 7, overrides: {} };
const amplitude = (value: number): LevelRecipeSetting => ({
  ...saved,
  overrides: { "ground.amplitude": value },
});

/** A follower over a recording seam and a manual clock. */
function rig() {
  const timers = manualTimers();
  const calls: (LevelRecipeSetting | null)[] = [];
  const follower = createCriticalPreviewFollower({
    preview: (setting) => {
      calls.push(setting);
      return Promise.resolve({ ok: true, code: "", revision: calls.length });
    },
    library: () => library,
    timers,
  });
  follower.observe(saved, saved);
  return { timers, calls, follower };
}

Deno.test("the throttle sends the first value at once and the latest one per interval", () => {
  const timers = manualTimers();
  const sent: number[] = [];
  const throttle = createThrottle((value: number) => sent.push(value), timers);
  throttle.push(1);
  throttle.push(2);
  throttle.push(3);
  assertEquals(sent, [1]);
  timers.advance(CRITICAL_PREVIEW_INTERVAL_MS - 1);
  assertEquals(sent, [1]);
  timers.advance(1);
  assertEquals(sent, [1, 3]);
  timers.advance(500);
  throttle.push(4);
  assertEquals(sent, [1, 3, 4]);
});

Deno.test("a slider drag previews at most once per 100 ms, ending on its last value", () => {
  const { timers, calls, follower } = rig();
  for (let value = 1; value <= 10; value++) {
    follower.observe(amplitude(value), saved);
    timers.advance(16); // one Frame per input event
  }
  timers.advance(CRITICAL_PREVIEW_INTERVAL_MS);
  assertEquals(calls.length <= Math.ceil((10 * 16) / CRITICAL_PREVIEW_INTERVAL_MS) + 1, true);
  assertEquals(calls[0], amplitude(1));
  assertEquals(calls.at(-1), amplitude(10));
  assertEquals(follower.active, true);
});

Deno.test("cosmetic overrides only change the working settings: no preview call", () => {
  const { timers, calls, follower } = rig();
  follower.observe({ ...saved, overrides: { "grass.density": 0.2 } }, saved);
  timers.advance(1000);
  assertEquals(calls, []);
  follower.observe({ ...saved, seed: 8 }, saved);
  assertEquals(calls, [{ ...saved, seed: 8 }]);
});

Deno.test("undo or revert back to the document's setting sends criticalPreview(null)", () => {
  const { timers, calls, follower } = rig();
  follower.observe(amplitude(3), saved);
  timers.advance(1000);
  follower.observe(saved, saved); // Undo to the document's setting
  timers.advance(1000);
  assertEquals(calls, [amplitude(3), null]);
  assertEquals(follower.active, false);
  follower.observe(saved, saved); // nothing changed: nothing sent
  timers.advance(1000);
  assertEquals(calls.length, 2);
});

Deno.test("a Save ends the preview without a call; no preview means no null", () => {
  const { timers, calls, follower } = rig();
  follower.observe(amplitude(3), saved);
  follower.observe(amplitude(3), amplitude(3)); // saved: the document now holds the preview
  timers.advance(1000);
  assertEquals(calls, [amplitude(3)]);
  assertEquals(follower.active, false);
  // A setting that equals the document without a running preview sends nothing.
  const quiet = rig();
  quiet.follower.observe({ ...saved, overrides: { "grass.density": 0.2 } }, saved);
  quiet.follower.observe(saved, saved);
  quiet.timers.advance(1000);
  assertEquals(quiet.calls, []);
});

Deno.test("opening another Level while a preview runs sends criticalPreview(null) at once", () => {
  const { timers, calls, follower } = rig();
  follower.observe(saved, saved, "level.yard");
  follower.observe(amplitude(3), saved, "level.yard");
  assertEquals(calls, [amplitude(3)]);
  // "Discard edits" and open the attic: no Save, so the server would keep the yard's preview.
  const attic: LevelRecipeSetting = { name: "yard.test", seed: 9, overrides: {} };
  follower.observe(attic, attic, "level.attic");
  assertEquals(calls, [amplitude(3), null]);
  assertEquals(follower.active, false);
  timers.advance(1000);
  assertEquals(calls, [amplitude(3), null], "nothing trails");
  // Without a running preview another Level sends nothing.
  follower.observe(saved, saved, "level.yard");
  assertEquals(calls, [amplitude(3), null]);
});

Deno.test("disposing the follower ends a running preview; an idle one sends nothing", () => {
  const { calls, follower } = rig();
  follower.observe(amplitude(3), saved);
  follower.dispose();
  assertEquals(calls, [amplitude(3), null]);
  const idle = rig();
  idle.follower.dispose();
  assertEquals(idle.calls, []);
});

Deno.test("a seam that fails or throws marks the status failed with its code", async () => {
  const timers = manualTimers();
  const follower = createCriticalPreviewFollower({
    preview: () => {
      throw Object.assign(new Error("Preview needs a Room"), { code: "TAE9023" });
    },
    library: () => library,
    timers,
  });
  follower.observe(saved, saved);
  follower.observe(amplitude(2), saved);
  await Promise.resolve();
  const status = follower.status.value;
  assertEquals(status.state === "failed" ? status.code : "", "TAE9023");
});
