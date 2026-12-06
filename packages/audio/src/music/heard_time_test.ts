/**
 * The heard-time formula (M15 contract §4.2): output timestamp, latency fallback and the mapping
 * to `performance.now()`.
 *
 * @module
 */

import { assertAlmostEquals } from "@std/assert";
import { createFakeAudioContext } from "../../testing.ts";
import { HeardClock } from "./heard_time.ts";

Deno.test("a running output timestamp gives the heard time", () => {
  const context = createFakeAudioContext({ outputLatency: 0.04 });
  context.setTime(2);
  let perfOffset = 0;
  const clock = new HeardClock(context, () => context.performanceNow() + perfOffset);
  assertAlmostEquals(clock.heardTime(), 1.96, 1e-9);
  perfOffset = 10; // 10 ms after the timestamp was taken
  assertAlmostEquals(clock.heardTime(), 1.97, 1e-9);
  perfOffset = 0;
  assertAlmostEquals(clock.performanceTimeOf(2.5), context.performanceNow() + 540, 1e-6);
});

Deno.test("without a running output the heard time is currentTime minus the latency", () => {
  const context = createFakeAudioContext({ outputLatency: 0.05 });
  context.outputRunning = false;
  context.setTime(3);
  const clock = new HeardClock(context, () => 500);
  assertAlmostEquals(clock.heardTime(), 2.95, 1e-9);
  assertAlmostEquals(clock.performanceTimeOf(3), 550, 1e-6);
  const bare = new HeardClock({ currentTime: 3, baseLatency: 0.01 }, () => 0);
  assertAlmostEquals(bare.heardTime(), 2.99, 1e-9, "baseLatency without outputLatency");
});
