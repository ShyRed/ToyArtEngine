/**
 * `game.profiler.longFrames()` (PERF-18, M23 §7.2): the Simulation profiler's Long Frames as
 * copies, recorded only while profiling, and the same list in `__toyart.perf().longFrames`.
 *
 * @module
 */

import { assertEquals, assertNotStrictEquals } from "@std/assert";
import { createSimulation, definePlugin, defineSystem, LONG_FRAME_MS } from "@toyart/core";
import { createGame, defineLevel } from "../../mod.ts";
import { createGameProfiler } from "./game_profiler.ts";

/** A Simulation on a fake clock with one System that takes `ms[0]` per Frame. */
function slowSimulation() {
  const clock = { now: 0 };
  const ms = new Float64Array([1]);
  const plugin = definePlugin({
    name: "game",
    systems: { move: defineSystem({ phase: "tick", run: () => void (clock.now += ms[0]) }) },
  });
  return { simulation: createSimulation({ plugins: [plugin], now: () => clock.now }), ms };
}

Deno.test("longFrames() lists the Frames over LONG_FRAME_MS while profiling, as copies", async () => {
  const { simulation, ms } = slowSimulation();
  const profiler = createGameProfiler(simulation.profiler);
  ms[0] = LONG_FRAME_MS + 10;
  simulation.advance(1 / 60);
  simulation.advance(1 / 60);
  assertEquals(profiler.longFrames(), [], "nothing is recorded while the profiler is off");

  await profiler.enable();
  simulation.advance(1 / 60); // Frame 3, judged when Frame 4 starts
  ms[0] = 1;
  simulation.advance(1 / 60);
  const frames = profiler.longFrames();
  assertEquals(frames.length, 1);
  assertEquals(frames[0].frame, 3);
  assertEquals(frames[0].frameMs, LONG_FRAME_MS + 10);
  assertEquals(frames[0].topSystem, { name: "game.move", ms: LONG_FRAME_MS + 10 });
  assertEquals(frames[0].cause, "system");
  assertNotStrictEquals(profiler.longFrames()[0], frames[0], "each call copies");
});

Deno.test("__toyart.perf() carries longFrames as JSON", async () => {
  const game = createGame({ headless: true, level: defineLevel({ name: "longFramesTest" }) });
  await game.start();
  await game.loadAutomation();
  try {
    const perf = game.automation!.perf();
    assertEquals(perf.longFrames, []);
    game.step(1);
    assertEquals(game.automation!.perf().longFrames, [...game.profiler.longFrames()]);
  } finally {
    game.stop();
  }
});
