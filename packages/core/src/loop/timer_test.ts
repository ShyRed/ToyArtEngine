import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "../errors/toyart_error.ts";
import { SimulationClock, type TickTime, timer } from "./time.ts";

/** A TickTime at `tick` for a 60 Hz clock. */
function at(tick: number, tickRate = 60): TickTime {
  const fixedDelta = 1 / tickRate;
  return { delta: fixedDelta, fixedDelta, tick, elapsed: tick * fixedDelta };
}

Deno.test("timer.start returns tick + ceil(seconds * tickRate - 1e-9)", () => {
  assertEquals(timer.start(at(10), 1), 70);
  assertEquals(timer.start(at(0), 0.5), 30); // not 31: the epsilon absorbs float error
  assertEquals(timer.start(at(0), 0.1), 6);
  assertEquals(timer.start(at(0), 0.01), 1); // a partial Tick rounds up
  assertEquals(timer.start(at(5), 0), 5);
  assertEquals(timer.start(at(0, 50), 1), 50);
});

Deno.test("timer.start treats negative and NaN durations as zero", () => {
  assertEquals(timer.start(at(7), -1), 7);
  assertEquals(timer.start(at(7), Number.NaN), 7);
});

Deno.test("timer.done is true once the end Tick is reached; -1 means never started", () => {
  const end = timer.start(at(0), 1);
  assertEquals(timer.done(at(59), end), false);
  assertEquals(timer.done(at(60), end), true);
  assertEquals(timer.done(at(61), end), true);
  assertEquals(timer.done(at(1000), -1), false);
});

Deno.test("timer.remaining counts down in seconds and is 0 when done or never started", () => {
  const end = timer.start(at(0), 1);
  assertAlmostEquals(timer.remaining(at(0), end), 1, 1e-12);
  assertAlmostEquals(timer.remaining(at(30), end), 0.5, 1e-12);
  assertEquals(timer.remaining(at(60), end), 0);
  assertEquals(timer.remaining(at(90), end), 0);
  assertEquals(timer.remaining(at(0), -1), 0);
});

Deno.test("timers work with FrameTime (the time Resource) as well", () => {
  const clock = new SimulationClock(60);
  clock.tick = 120;
  const end = timer.start(clock, 2);
  assertEquals(end, 240);
  assertEquals(timer.done(clock, end), false);
  clock.tick = 240;
  assertEquals(timer.done(clock, end), true);
});

Deno.test("setScale accepts 0..4 inclusive and throws TAE1106 otherwise", () => {
  const clock = new SimulationClock(60);
  for (const scale of [0, 0.5, 1, 4]) {
    clock.setScale(scale);
    assertEquals(clock.scale, scale);
  }
  for (const scale of [4.01, -0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const error = assertThrows(() => clock.setScale(scale));
    assert(isToyArtError(error, "TAE1106"), String(error));
  }
  assertEquals(clock.scale, 4);
});

Deno.test("the clock derives fixedDelta and elapsed from tickRate and tick", () => {
  const clock = new SimulationClock(50);
  assertEquals(clock.tickRate, 50);
  assertEquals(clock.fixedDelta, 0.02);
  clock.tick = 25;
  assertEquals(clock.elapsed, 0.5);
  assertEquals(clock.tickTime.tick, 25);
  assertEquals(clock.tickTime.elapsed, 0.5);
  assertEquals(clock.tickTime.delta, 0.02);
  assert(!("alpha" in clock.tickTime));
});

Deno.test("pause and resume toggle paused", () => {
  const clock = new SimulationClock(60);
  clock.pause();
  assertEquals(clock.paused, true);
  clock.resume();
  assertEquals(clock.paused, false);
});

Deno.test("delta is n * fixedDelta in step Frames and realDelta * scale (0 paused) in advance Frames", () => {
  const clock = new SimulationClock(60);
  clock.beginStepFrame(3);
  assertEquals([clock.frame, clock.realDelta, clock.delta], [1, 0, 3 / 60]);
  clock.beginAdvanceFrame(0.1, 2);
  assertEquals([clock.frame, clock.realDelta, clock.delta], [2, 0.1, 0.2]);
  clock.pause();
  clock.beginAdvanceFrame(0.1, 2);
  assertEquals(clock.delta, 0);
});

Deno.test("timer.windowTicks counts the whole Ticks of an inclusive tolerance window", () => {
  assertEquals(timer.windowTicks(at(0), 0.1), 6); // coyote time
  assertEquals(timer.windowTicks(at(0), 0.12), 7); // jump buffer
  assertEquals(timer.windowTicks(at(500), 0.12), 7); // independent of the current Tick
  assertEquals(timer.windowTicks(at(0), 0), 0);
  assertEquals(timer.windowTicks(at(0), 1), 60);
  assertEquals(timer.windowTicks(at(0), 0.5), 30); // the epsilon absorbs float error
});

Deno.test("timer.windowTicks treats negative and NaN windows as empty", () => {
  assertEquals(timer.windowTicks(at(0), -0.1), 0);
  assertEquals(timer.windowTicks(at(0), Number.NaN), 0);
});

Deno.test("timer.windowTicks follows the tick rate (30 Hz)", () => {
  assertEquals(timer.windowTicks(at(0, 30), 0.1), 3);
  assertEquals(timer.windowTicks(at(0, 30), 0.12), 3);
  assertEquals(timer.windowTicks(at(0, 30), 0.2), 6);
});
