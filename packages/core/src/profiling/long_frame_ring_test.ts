/**
 * Long Frames (PERF-18; M23 contract §7.2): the {@link LongFrameRing} classifies the cause in the
 * contract's order, wraps at LONG_FRAME_RING, returns copies, and the Simulation profiler records a
 * Frame over LONG_FRAME_MS (start to next start) with its slowest System, its simulation and render
 * CPU ms and the Work Queues whose `completed()` advanced, only while profiling is enabled. Gaps
 * the loop leaves on purpose (`resetLongFrameClock()`, `step()`) are never Long Frames.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createSimulation } from "../loop/simulation.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import { createCountedQueue } from "../work/counted_queue.ts";
import { RingSimulationProfiler } from "./system_profiler.ts";
import {
  LONG_FRAME_FIELD,
  LONG_FRAME_MAX_WORK,
  LONG_FRAME_MS,
  LONG_FRAME_RING,
  type LongFrameCause,
  LongFrameRing,
} from "./long_frames.ts";

/** Commits one Frame with the given numbers into `ring`. */
function commit(
  ring: LongFrameRing,
  frame: {
    frameMs: number;
    simulationMs?: number;
    renderCpuMs?: number;
    top?: [string, number];
    work?: string[];
    frame?: number;
  },
): void {
  ring.next[LONG_FRAME_FIELD.frame] = frame.frame ?? 1;
  ring.next[LONG_FRAME_FIELD.startMs] = 100;
  ring.next[LONG_FRAME_FIELD.frameMs] = frame.frameMs;
  ring.next[LONG_FRAME_FIELD.simulationMs] = frame.simulationMs ?? 0;
  ring.next[LONG_FRAME_FIELD.renderCpuMs] = frame.renderCpuMs ?? 0;
  if (frame.top !== undefined) {
    ring.nextTopSystem = frame.top[0];
    ring.next[LONG_FRAME_FIELD.topSystemMs] = frame.top[1];
  }
  for (const name of frame.work ?? []) ring.addWork(name);
  ring.commit();
}

/** The cause the ring gives one Frame. */
function causeOf(frame: Parameters<typeof commit>[1]): LongFrameCause {
  const ring = new LongFrameRing();
  commit(ring, frame);
  return ring.toArray()[0].cause;
}

Deno.test("the cause follows §7.2: system, render, work, outside", () => {
  assertEquals(LONG_FRAME_MS, 50);
  assertEquals(LONG_FRAME_RING, 64);
  // One System took at least half the Frame, even with work and high render CPU.
  assertEquals(
    causeOf({ frameMs: 80, simulationMs: 45, renderCpuMs: 45, top: ["a.slow", 40], work: ["x"] }),
    "system",
  );
  // Render CPU took at least half; no single System did.
  assertEquals(
    causeOf({ frameMs: 80, simulationMs: 2, renderCpuMs: 40, top: ["render.draw", 30] }),
    "render",
  );
  // A Work Queue completed work and neither of the above holds.
  assertEquals(
    causeOf({ frameMs: 80, simulationMs: 5, renderCpuMs: 10, top: ["a.b", 5], work: ["bakes"] }),
    "work",
  );
  // The engine measured under half the Frame: GC, the browser or other scripts.
  assertEquals(
    causeOf({ frameMs: 80, simulationMs: 5, renderCpuMs: 10, top: ["a.b", 5] }),
    "outside",
  );
  assertEquals(causeOf({ frameMs: 80 }), "outside");
});

Deno.test("engine time over half the Frame spread over Systems is render or system by the larger part", () => {
  assertEquals(
    causeOf({ frameMs: 80, simulationMs: 15, renderCpuMs: 30, top: ["a.b", 10] }),
    "render",
  );
  assertEquals(
    causeOf({ frameMs: 80, simulationMs: 30, renderCpuMs: 15, top: ["a.b", 10] }),
    "system",
  );
});

Deno.test("the ring keeps the last LONG_FRAME_RING Frames, oldest first", () => {
  const ring = new LongFrameRing();
  assertEquals(ring.toArray(), []);
  for (let frame = 1; frame <= LONG_FRAME_RING + 6; frame++) commit(ring, { frameMs: 60, frame });
  const frames = ring.toArray();
  assertEquals(ring.size, LONG_FRAME_RING);
  assertEquals(frames.length, LONG_FRAME_RING);
  assertEquals(frames[0].frame, 7);
  assertEquals(frames.at(-1)!.frame, LONG_FRAME_RING + 6);
  ring.clear();
  assertEquals([ring.size, ring.toArray()], [0, []]);
});

Deno.test("toArray returns copies with every field; work is capped at LONG_FRAME_MAX_WORK", () => {
  const ring = new LongFrameRing();
  const many = Array.from({ length: LONG_FRAME_MAX_WORK + 3 }, (_, i) => `q${i}`);
  commit(ring, {
    frame: 42,
    frameMs: 75.5,
    simulationMs: 3,
    renderCpuMs: 4,
    top: ["a.b", 2],
    work: many,
  });
  commit(ring, { frame: 43, frameMs: 51 });
  const [first, second] = ring.toArray();
  assertEquals(first, {
    frame: 42,
    startMs: 100,
    frameMs: 75.5,
    simulationMs: 3,
    renderCpuMs: 4,
    topSystem: { name: "a.b", ms: 2 },
    work: many.slice(0, LONG_FRAME_MAX_WORK),
    cause: "work",
  });
  assertEquals([second.topSystem, second.work], [null, []], "the next record starts empty");
  (first.work as string[]).push("changed");
  assertEquals(ring.toArray()[0].work.length, LONG_FRAME_MAX_WORK, "a copy");
});

/** A Simulation on a fake clock whose `slow` System takes `slowMs[0]` ms per Frame. */
function longFrameSimulation(profile = true) {
  const clock = { now: 1_000 };
  const slowMs = new Float64Array([1]);
  const plugin = definePlugin({
    name: "timed",
    systems: {
      slow: defineSystem({ phase: "tick", run: () => void (clock.now += slowMs[0]) }),
      draw: defineSystem({ phase: "render", run: () => void (clock.now += 2) }),
    },
  });
  const simulation = createSimulation({ plugins: [plugin], profile, now: () => clock.now });
  const queue = createCountedQueue("texture-bakes");
  simulation.world.resource("workQueues").register(queue);
  return { simulation, clock, slowMs, queue };
}

/** One Tick per `advance()` Frame at the default 60 Hz. */
const TICK_SECONDS = 1 / 60;

Deno.test("the profiler records a Frame over LONG_FRAME_MS from its start to the next start", () => {
  const { simulation, clock, slowMs, queue } = longFrameSimulation();
  simulation.advance(TICK_SECONDS); // Frame 1: 3 ms
  slowMs[0] = 60;
  simulation.advance(TICK_SECONDS); // Frame 2: the slow System takes 60 ms
  slowMs[0] = 1;
  simulation.advance(TICK_SECONDS); // Frame 3 starts: Frame 2 is judged
  assertEquals(simulation.profiler.longFrames().length, 1);
  const [slow] = simulation.profiler.longFrames();
  assertEquals(slow.frame, 2);
  assertEquals(slow.frameMs, 62);
  assertEquals([slow.simulationMs, slow.renderCpuMs], [60, 2]);
  assertEquals(slow.topSystem, { name: "timed.slow", ms: 60 });
  assertEquals(slow.cause, "system");

  // Time outside the engine's Frame: GC or the browser.
  clock.now += 70;
  simulation.advance(TICK_SECONDS);
  // A Work Queue completed work in a slow Frame the engine did not spend.
  queue.started();
  queue.finished();
  clock.now += 70;
  simulation.advance(TICK_SECONDS);
  const frames = simulation.profiler.longFrames();
  assertEquals(frames.map((frame) => [frame.frame, frame.cause, frame.work]), [
    [2, "system", []],
    [3, "outside", []],
    [4, "work", ["texture-bakes"]],
  ]);
  assertEquals(frames[1].startMs, 1_000 + 3 + 62);
});

Deno.test("Long Frames are recorded only while profiling; enable() starts afresh", () => {
  const { simulation, clock } = longFrameSimulation(false);
  for (let frame = 0; frame < 3; frame++) {
    clock.now += 100;
    simulation.advance(TICK_SECONDS);
  }
  assertEquals(simulation.profiler.longFrames(), []);
  simulation.profiler.enable();
  simulation.advance(TICK_SECONDS);
  clock.now += 100;
  simulation.advance(TICK_SECONDS);
  assertEquals(simulation.profiler.longFrames().length, 1);
  simulation.profiler.disable();
  clock.now += 100;
  simulation.advance(TICK_SECONDS);
  simulation.profiler.enable(); // a fresh start: keeps nothing from before
  assertEquals(simulation.profiler.longFrames(), []);
  // The gap while disabled is not a Long Frame of the first Frame after enable().
  simulation.advance(TICK_SECONDS);
  assertEquals(simulation.profiler.longFrames(), []);
});

Deno.test("resetLongFrameClock() keeps a deliberate gap (hidden page, idle, still) out of the record", () => {
  const { simulation, clock } = longFrameSimulation();
  simulation.advance(TICK_SECONDS);
  // An idle editor works once per second: the loop resets the clock before each such Frame.
  for (let frame = 0; frame < 3; frame++) {
    clock.now += 1_000;
    simulation.profiler.resetLongFrameClock();
    simulation.advance(TICK_SECONDS);
  }
  assertEquals(simulation.profiler.longFrames(), []);
  clock.now += 5_000;
  simulation.advance(TICK_SECONDS);
  assertEquals(simulation.profiler.longFrames().length, 1, "without a reset the gap is judged");
  // Frames after the gap are judged again.
  clock.now += 70;
  simulation.advance(TICK_SECONDS);
  assertEquals(simulation.profiler.longFrames().length, 2);
  simulation.profiler.resetLongFrameClock();
  simulation.profiler.resetLongFrameClock(); // idempotent
  clock.now += 70;
  simulation.advance(TICK_SECONDS);
  assertEquals(simulation.profiler.longFrames().length, 2);
});

Deno.test("a step() Frame is never judged against the gap before or after it", () => {
  const { simulation, clock, slowMs } = longFrameSimulation();
  simulation.advance(TICK_SECONDS);
  clock.now += 500; // a test waits between Frames
  simulation.step(1);
  clock.now += 500;
  simulation.step(1);
  clock.now += 500;
  simulation.advance(TICK_SECONDS);
  assertEquals(simulation.profiler.longFrames(), []);
  // A slow advance() Frame after a step() is still judged at the next start.
  slowMs[0] = 60;
  simulation.advance(TICK_SECONDS);
  slowMs[0] = 1;
  simulation.advance(TICK_SECONDS);
  assertEquals(simulation.profiler.longFrames().map((frame) => frame.cause), ["system"]);
});

Deno.test("a reset while a Frame runs keeps that Frame out of the record too", () => {
  const clock = { now: 0 };
  const profiler = new RingSimulationProfiler([], () => clock.now);
  profiler.enable();
  profiler.beginFrame(0);
  profiler.resetLongFrameClock(); // the page hid while Frame 1 ran
  profiler.endFrame();
  clock.now += 5_000;
  profiler.beginFrame(1);
  profiler.endFrame();
  clock.now += 70;
  profiler.beginFrame(2); // Frame 2 is judged again
  assertEquals(profiler.longFrames().map((frame) => [frame.frame, frame.frameMs]), [[2, 70]]);
});
