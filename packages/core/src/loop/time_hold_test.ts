/**
 * Tick holds (M04 §4.6, D10, WLD-02): `time.hold(reason)` stops Tick accumulation while Frames keep
 * running, holds stack, are separate from pause, clear the accumulator on the last release (no
 * catch-up burst) and are ignored by step(); `simulation.setStepGuard` runs before every Tick of
 * step() and may throw.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { definePlugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import { createSimulation } from "./simulation.ts";

const FRAME = 1 / 60;

Deno.test("time.hold lists reasons oldest first; releases are independent and idempotent", () => {
  const simulation = createSimulation();
  const time = simulation.time;
  assertEquals(time.holds, []);
  const releaseA = time.hold("level:level.a");
  const releaseB = time.hold("level:level.a");
  const releaseC = time.hold("other");
  assertEquals(time.holds, ["level:level.a", "level:level.a", "other"]);
  releaseB();
  releaseB();
  assertEquals(time.holds, ["level:level.a", "other"]);
  releaseA();
  releaseC();
  assertEquals(time.holds, []);
  simulation.dispose();
});

Deno.test("two stacked holds: Ticks resume only after both are released, in any order", () => {
  const simulation = createSimulation();
  simulation.advance(FRAME);
  assertEquals(simulation.time.tick, 1);
  const releaseFirst = simulation.time.hold("first");
  const releaseSecond = simulation.time.hold("second");
  const frameBefore = simulation.time.frame;
  for (let i = 0; i < 10; i++) assertEquals(simulation.advance(FRAME).ticksRun, 0);
  assertEquals(simulation.time.tick, 1, "no Tick while held");
  assertEquals(simulation.time.frame, frameBefore + 10, "Frames keep running");
  releaseFirst();
  assertEquals(simulation.advance(FRAME).ticksRun, 0, "one hold still active");
  releaseSecond();
  assertEquals(simulation.advance(FRAME).ticksRun, 1);
  assertEquals(simulation.time.tick, 2);
  simulation.dispose();
});

Deno.test("pause and hold are separate: the last release does not resume, resume does not release", () => {
  const simulation = createSimulation();
  const release = simulation.time.hold("loading");
  simulation.time.pause();
  simulation.time.resume();
  assertEquals(simulation.advance(FRAME).ticksRun, 0, "resume() does not lift a hold");
  simulation.time.pause();
  release();
  assertEquals(simulation.advance(FRAME).ticksRun, 0, "still paused after the last release");
  simulation.time.resume();
  assertEquals(simulation.advance(FRAME).ticksRun, 1);
  simulation.dispose();
});

Deno.test("no catch-up burst after a 2 s hold; dropped Ticks and alpha stay put while held", () => {
  const held = createSimulation();
  held.advance(FRAME * 1.5); // leaves half a Tick in the accumulator
  const alpha = held.time.alpha;
  const release = held.time.hold("loading");
  for (let i = 0; i < 120; i++) held.advance(FRAME);
  assertEquals(held.time.droppedTicks, 0);
  assertEquals(held.time.alpha, alpha, "alpha keeps its last value while held");
  held.advance(2); // one long Frame while held accumulates nothing either
  assertEquals([held.time.tick, held.time.droppedTicks], [1, 0]);
  release();
  const afterRelease = held.advance(FRAME * 2.5).ticksRun;

  const fresh = createSimulation();
  const freshTicks = fresh.advance(FRAME * 2.5).ticksRun;
  assertEquals(afterRelease, freshTicks, "the accumulator was cleared on the last release");
  assertEquals(afterRelease, 2);
  held.dispose();
  fresh.dispose();
});

Deno.test("step() runs while held, and holds may be taken and released inside a phase", () => {
  const simulation = createSimulation({
    plugins: [definePlugin({
      name: "holder",
      doc: "Takes a Tick hold from a System.",
      systems: {
        hold: defineSystem({
          phase: "tick",
          doc: "Holds Ticks at Tick 2.",
          run(world, ctx) {
            if (ctx.time.tick === 2) world.resource("time").hold("from-a-system");
          },
        }),
      },
    })],
  });
  simulation.step(5);
  assertEquals(simulation.time.tick, 5, "step() ignores holds");
  assertEquals(simulation.time.holds, ["from-a-system"]);
  assertEquals(simulation.advance(FRAME).ticksRun, 0);
  simulation.dispose();
});

Deno.test("a hold taken during a catch-up Tick stops the rest of that Frame's catch-up", () => {
  let release: (() => void) | null = null;
  const simulation = createSimulation({
    plugins: [definePlugin({
      name: "holder",
      doc: "Takes a Tick hold from a System.",
      systems: {
        hold: defineSystem({
          phase: "tick",
          doc: "Holds Ticks at Tick 1.",
          run(world, ctx) {
            if (ctx.time.tick === 1 && release === null) {
              release = world.resource("time").hold("mid-frame");
            }
          },
        }),
      },
    })],
  });
  const report = simulation.advance(FRAME * 3);
  assertEquals(report.ticksRun, 2, "Ticks 0 and 1 run: the catch-up stops at the holding Tick");
  assertEquals(report.ticksDropped, 0, "Ticks cut by a hold are not dropped");
  assertEquals(simulation.time.droppedTicks, 0);
  assertEquals(simulation.advance(FRAME).ticksRun, 0);
  release!();
  assertEquals(simulation.advance(FRAME).ticksRun, 1);
  simulation.dispose();
});

Deno.test("a hold taken in an afterTick during catch-up stops the burst at that Tick", () => {
  const simulation = createSimulation({
    plugins: [definePlugin({
      name: "afterTickHolder",
      doc: "Takes a Tick hold from an afterTick callback, as LevelControl does at a switch.",
      systems: {
        hold: defineSystem({
          phase: "tick",
          doc: "At Tick 2, queues an afterTick that holds Ticks.",
          run(world, ctx) {
            if (ctx.time.tick === 2) {
              simulation.afterTick(() => world.resource("time").hold("level:switch"));
            }
          },
        }),
      },
    })],
  });
  assertEquals(simulation.advance(FRAME * 4).ticksRun, 3, "Ticks 0, 1 and 2 run; 3 does not");
  assertEquals(simulation.time.tick, 3);
  simulation.dispose();
});

Deno.test("setStepGuard runs before every Tick of step(); a throw stops at the boundary", () => {
  const simulation = createSimulation();
  let calls = 0;
  simulation.setStepGuard(() => {
    calls++;
    if (simulation.time.tick === 2) throw new Error("held");
  });
  simulation.step(1);
  assertEquals([calls, simulation.time.tick], [1, 1]);
  assertThrows(() => simulation.step(5), Error, "held");
  assertEquals(simulation.time.tick, 2, "the Ticks before the throw stay");
  simulation.setStepGuard(null);
  simulation.step(1);
  assertEquals(simulation.time.tick, 3);
  simulation.advance(FRAME);
  assertEquals(calls, 3, "advance() never calls the step guard");
  simulation.dispose();
});
