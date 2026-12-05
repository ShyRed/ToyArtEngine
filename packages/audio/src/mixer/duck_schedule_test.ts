/**
 * The pure ducking schedule (M14 contract §5.3): holds from trigger intervals, the events of a
 * hold, overlapping voices that extend it and several rules that multiply.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { dbToGain } from "./gain_math.ts";
import { duckAmountAt, duckEvents, duckHolds } from "./duck_schedule.ts";

const RULE = { amountDb: 6, attackS: 0.05, releaseS: 0.4 };

Deno.test("one voice holds −6 dB from its start to its end, then releases", () => {
  const holds = duckHolds(RULE, [{ start: 1, end: 2 }]);
  assertEquals(holds, [{ ...RULE, start: 1, end: 2 }]);
  const events = duckEvents(holds, 0.5);
  assertEquals(events.length, 2);
  assertEquals(events[0].time, 1);
  assertAlmostEquals(events[0].gain, dbToGain(-6), 1e-12);
  assertAlmostEquals(events[0].timeConstant, 0.05 / 3, 1e-12);
  assertEquals(events[1].time, 2);
  assertEquals(events[1].gain, 1);
  assertAlmostEquals(events[1].timeConstant, 0.4 / 3, 1e-12);
});

Deno.test("overlapping voices extend one hold to the latest end", () => {
  const holds = duckHolds(RULE, [{ start: 1.5, end: 3 }, { start: 1, end: 2 }]);
  assertEquals(holds, [{ ...RULE, start: 1, end: 3 }]);
  const events = duckEvents(holds, 1);
  assertEquals(events.map((event) => event.time), [1, 3]);
});

Deno.test("separate voices make separate holds", () => {
  const holds = duckHolds(RULE, [{ start: 1, end: 2 }, { start: 4, end: 5 }]);
  assertEquals(holds.length, 2);
  assertEquals(duckEvents(holds, 0).map((event) => [event.time, event.gain === 1]), [
    [1, false],
    [2, true],
    [4, false],
    [5, true],
  ]);
});

Deno.test("loops hold until stopped; a voice stopped early releases from now", () => {
  const looping = duckHolds(RULE, [{ start: 1, end: Infinity }]);
  assertEquals(duckEvents(looping, 1).length, 1);
  const stopped = duckHolds(RULE, [{ start: 1, end: 2.5 }]);
  const events = duckEvents(stopped, 2.5);
  assertEquals(events, [{ time: 2.5, gain: 1, timeConstant: 0.4 / 3 }]);
});

Deno.test("several rules on one target multiply (dB add)", () => {
  const holds = [
    ...duckHolds(RULE, [{ start: 1, end: 3 }]),
    ...duckHolds({ amountDb: 4, attackS: 0.02, releaseS: 0.3 }, [{ start: 2, end: 2.5 }]),
  ];
  assertEquals(duckAmountAt(holds, 2.2), 10);
  const events = duckEvents(holds, 0);
  assertEquals(events.map((event) => event.time), [1, 2, 2.5, 3]);
  assertAlmostEquals(events[1].gain, dbToGain(-10), 1e-12);
  assertAlmostEquals(events[2].gain, dbToGain(-6), 1e-12);
  assertAlmostEquals(events[2].timeConstant, 0.1, 1e-12);
});
