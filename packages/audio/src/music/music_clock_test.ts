/**
 * The Music Clock (M15 contract §4.1): tempo map round trips, tempo changes and bar boundaries.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { LoopingMusicClock, MusicClock } from "./music_clock.ts";

Deno.test("a constant tempo maps beats to seconds from the start time", () => {
  const clock = new MusicClock(2, 120, 4);
  assertEquals(clock.timeOf(0), 2);
  assertEquals(clock.timeOf(4), 4);
  assertEquals(clock.beatAt(3), 2);
  assertEquals(clock.bpm, 120);
  assertEquals(clock.bpmAt(100), 120);
  assertEquals(clock.timeOf(-2), 1, "negative beats extrapolate the first tempo");
});

Deno.test("tempo changes bend the map at their beats", () => {
  const clock = new MusicClock(0, 60, 4, [{ beat: 4, bpm: 120 }, { beat: 8, bpm: 30 }]);
  assertEquals(clock.timeOf(4), 4);
  assertEquals(clock.timeOf(8), 6);
  assertEquals(clock.timeOf(9), 8);
  assertEquals(clock.bpmAt(5), 120);
  assertEquals(clock.bpmAt(8), 30);
  assertEquals(clock.beatAt(5), 6);
});

Deno.test("a tempo change at beat 0 replaces the base tempo", () => {
  const clock = new MusicClock(0, 120, 4, [{ beat: 0, bpm: 90 }]);
  assertEquals(clock.bpm, 90);
  assertAlmostEquals(clock.timeOf(3), 2, 1e-12);
});

Deno.test("timeOf(beatAt(t)) round-trips within 1 µs over 10 000 beats", () => {
  const clock = new MusicClock(0.123, 97, 3, [
    { beat: 1000, bpm: 133 },
    { beat: 4321.5, bpm: 71 },
    { beat: 9000, bpm: 180 },
  ]);
  const end = clock.timeOf(10_000);
  for (let i = 0; i <= 1000; i++) {
    const time = 0.123 + (end - 0.123) * (i / 1000);
    assertAlmostEquals(clock.timeOf(clock.beatAt(time)), time, 1e-6);
  }
});

Deno.test("a period repeats the tempo map on every pass", () => {
  // 120 BPM for 4 beats (2 s), then 60 BPM for 4 beats (4 s): one pass of 8 beats lasts 6 s.
  const clock = new LoopingMusicClock(1, 120, 4, [{ beat: 4, bpm: 60 }], 8);
  assertAlmostEquals(clock.timeOf(8), 7, 1e-9, "pass two starts after 6 s");
  assertAlmostEquals(clock.timeOf(12), 9, 1e-9, "at 120 BPM again");
  assertAlmostEquals(clock.timeOf(16), 13, 1e-9);
  assertEquals(clock.bpmAt(9), 120);
  assertEquals(clock.bpmAt(13), 60);
  for (let i = 0; i <= 200; i++) {
    const time = 1 + i * 0.137;
    assertAlmostEquals(clock.timeOf(clock.beatAt(time)), time, 1e-6);
  }
  const once = new MusicClock(1, 120, 4, [{ beat: 4, bpm: 60 }]);
  assertAlmostEquals(once.timeOf(12), 11, 1e-9, "without a period the last tempo holds");
});

Deno.test("nextBarBeat and nextBeat give the first boundary at or after a time", () => {
  const clock = new MusicClock(1, 120, 4); // 0.5 s beats, 2 s bars
  assertEquals(clock.nextBarBeat(1), 0, "on a boundary");
  assertEquals(clock.nextBarBeat(1.01), 4);
  assertEquals(clock.nextBarBeat(3), 4);
  assertEquals(clock.nextBarBeat(3 + 1e-12), 4, "float noise counts as on it");
  assertEquals(clock.nextBeat(1.2), 1);
  assertEquals(clock.nextBeat(1.5), 1);
  assertEquals(clock.nextBarBeat(-1), -4, "before the start");
});
