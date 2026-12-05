/**
 * Music sync boundaries and loop points (M14 contract §8, §19.2).
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { musicLoopPoints, nextBoundary, trackPosition, unitSeconds } from "./music_timing.ts";

Deno.test("beats and bars at 120 BPM in 4/4", () => {
  assertEquals(unitSeconds(120, 4, "beat"), 0.5);
  assertEquals(unitSeconds(120, 4, "bar"), 2);
});

Deno.test("nextBoundary finds the next beat or bar of the current track", () => {
  // Started at t = 10; now t = 10.7 → 0.7 s in: next beat at 1.0 s, next bar at 2.0 s.
  assertAlmostEquals(nextBoundary(10, 10.7, 120, 4, "beat"), 11, 1e-9);
  assertAlmostEquals(nextBoundary(10, 10.7, 120, 4, "bar"), 12, 1e-9);
  // On a boundary: now.
  assertAlmostEquals(nextBoundary(10, 12, 120, 4, "bar"), 12, 1e-9);
  // No bpm: now.
  assertEquals(nextBoundary(10, 10.7, 0, 4, "bar"), 10.7);
});

Deno.test("nextBoundary accounts for loops", () => {
  // 96 BPM, 4/4 → 2.5 s bars; loop bars 1..3 (2.5 s .. 7.5 s).
  const loop = { startS: 2.5, endS: 7.5 };
  // 9 s after the start: position wraps to 2.5 + (9 − 2.5) % 5 = 4.0 → next bar at 5.0.
  assertAlmostEquals(trackPosition(9, 0, loop), 4, 1e-9);
  assertAlmostEquals(nextBoundary(0, 9, 96, 4, "bar"), 10, 1e-9);
  assertAlmostEquals(nextBoundary(0, 9, 96, 4, "bar", loop), 10, 1e-9);
  // A loop end that is not on a bar is a boundary too.
  const odd = { startS: 0, endS: 3 };
  assertAlmostEquals(nextBoundary(0, 2.6, 96, 4, "bar", odd), 3, 1e-9);
});

Deno.test("loop points come from seconds, else bars, else the whole file", () => {
  assertEquals(musicLoopPoints({ loopStartS: 1, loopEndS: 5 }, 8), { startS: 1, endS: 5 });
  assertEquals(
    musicLoopPoints({ bpm: 96, beatsPerBar: 4, loopStartBar: 1, loopEndBar: 3 }, 20),
    { startS: 2.5, endS: 7.5 },
  );
  assertEquals(musicLoopPoints({ bpm: 96, loopEndBar: 2 }, 20), { startS: 0, endS: 5 });
  assertEquals(musicLoopPoints({}, 8), { startS: 0, endS: 8 });
  assertEquals(musicLoopPoints({ loopStartS: 6, loopEndS: 2 }, 8), { startS: 0, endS: 8 });
  assertEquals(musicLoopPoints({ loopEndS: 30 }, 8), { startS: 0, endS: 8 });
});
