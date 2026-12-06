/**
 * The heard-time formula (M15 contract §4.2): output timestamp, latency fallback and the mapping
 * to `performance.now()`.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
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

Deno.test("a suspended context's stale timestamp does not run the heard time ahead", () => {
  const context = createFakeAudioContext({ outputLatency: 0.02 });
  context.setTime(5);
  let wallMs = context.performanceNow();
  const clock = new HeardClock(context, () => wallMs);
  assertAlmostEquals(clock.heardTime(), 4.98, 1e-9);
  // Hidden for 60 s: the context is suspended and keeps reporting its last position.
  context.outputTimestamp = { contextTime: 4.98, performanceTime: wallMs };
  context.setState("suspended");
  wallMs += 60_000;
  assertAlmostEquals(clock.heardTime(), 4.98, 1e-9, "currentTime minus the latency");
  // Resumed, before the first render quantum: the timestamp is still the old one.
  context.setState("running");
  assertAlmostEquals(clock.heardTime(), 4.98, 1e-9, "a stale timestamp is not used");
  assertAlmostEquals(clock.performanceTimeOf(5.98), wallMs + 1000, 1e-6);
});

Deno.test("the heard time never runs past currentTime", () => {
  const context = createFakeAudioContext();
  context.setTime(1);
  let wallMs = context.performanceNow();
  const clock = new HeardClock(context, () => wallMs);
  clock.heardTime();
  wallMs += 50; // the audio clock has not moved (a stalled render thread)
  assertEquals(clock.heardTime(), 1);
});

Deno.test("the output timestamp is sampled at most every 250 ms", () => {
  const context = createFakeAudioContext();
  let calls = 0;
  const counted = {
    get currentTime() {
      return context.currentTime;
    },
    state: "running" as const,
    getOutputTimestamp: () => {
      calls++;
      return context.getOutputTimestamp();
    },
  };
  const clock = new HeardClock(counted, () => context.performanceNow());
  for (let i = 0; i < 100; i++) {
    context.advance(0.005);
    assertAlmostEquals(clock.heardTime(), context.currentTime, 1e-9);
  }
  assertEquals(calls, 2, "0.5 s of reads sample twice");
});
