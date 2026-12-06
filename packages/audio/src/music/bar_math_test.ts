/**
 * Bar boundaries (M15 contract §5.1): the switch margin and synced starts.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { MUSIC_SWITCH_MARGIN_S } from "../audio_constants.ts";
import { barOfBeat, barsSeconds, barTime, nextSwitchBar, syncTime } from "./bar_math.ts";
import { MusicClock } from "./music_clock.ts";

const clock = new MusicClock(0, 120, 4); // 2 s bars

Deno.test("nextSwitchBar keeps the switch margin before the boundary", () => {
  assertEquals(nextSwitchBar(clock, 0.5), 1);
  assertEquals(nextSwitchBar(clock, 2 - MUSIC_SWITCH_MARGIN_S), 1, "exactly the margin");
  assertEquals(nextSwitchBar(clock, 2 - MUSIC_SWITCH_MARGIN_S / 2), 2, "inside the margin");
  assertEquals(nextSwitchBar(clock, -1), 0);
});

Deno.test("bar times and lengths follow the tempo map", () => {
  const bent = new MusicClock(0, 120, 4, [{ beat: 4, bpm: 60 }]);
  assertEquals(barTime(bent, 1), 2);
  assertEquals(barTime(bent, 2), 6);
  assertEquals(barsSeconds(bent, 0, 2), 6);
  assertEquals(barOfBeat(7.9, 4), 1);
  assertEquals(barOfBeat(8, 4), 2);
});

Deno.test("syncTime lands on the next beat or bar at least the margin ahead", () => {
  assertEquals(syncTime(clock, 0.3, "bar"), 2);
  assertEquals(syncTime(clock, 0.3, "beat"), 0.5);
  assertAlmostEquals(syncTime(clock, 0.3, "now"), 0.3 + MUSIC_SWITCH_MARGIN_S, 1e-12);
  assertAlmostEquals(syncTime(null, 1, "bar"), 1 + MUSIC_SWITCH_MARGIN_S, 1e-12);
  assertEquals(syncTime(clock, 0.48, "beat"), 1, "a beat inside the margin is skipped");
});
