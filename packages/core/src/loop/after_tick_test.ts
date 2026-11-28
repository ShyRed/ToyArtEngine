/**
 * Simulation.afterTick (M02 contract §3.3): callbacks run outside phases between Ticks, FIFO, and
 * follow the onSystemError policy as `core.afterTick`.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "../errors/toyart_error.ts";
import { captureLogs } from "../log/logger.ts";
import { definePlugin, type Plugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import { createSimulation, type Simulation, type SimulationOptions } from "./simulation.ts";

/** A Plugin with a tick System that logs "tick:<n>" and calls `onTick(tick)` (set per test). */
function ticker(log: string[], onTick: (tick: number) => void = () => {}): Plugin {
  return definePlugin({
    name: "ticker",
    systems: {
      log: defineSystem({
        run: (_world, ctx) => {
          log.push(`tick:${ctx.time.tick}`);
          onTick(ctx.time.tick);
        },
      }),
    },
  });
}

function simulationWith(plugin: Plugin, options: SimulationOptions = {}): Simulation {
  return createSimulation({ ...options, plugins: [plugin] });
}

Deno.test("a callback queued inside a Tick runs right after that Tick, between the Ticks of step(3)", () => {
  const log: string[] = [];
  // The tick callback runs only inside step(), after `simulation` is initialized.
  const simulation: Simulation = simulationWith(ticker(log, (tick) => {
    if (tick !== 0) return;
    simulation.afterTick(() => {
      log.push(`after:${simulation.time.tick}:${simulation.world.phase}`);
    });
  }));
  simulation.step(3);
  assertEquals(log, ["tick:0", "after:1:null", "tick:1", "tick:2"]);
  simulation.dispose();
});

Deno.test("a callback queued outside phases runs after the next Tick that runs", () => {
  const log: string[] = [];
  const simulation = simulationWith(ticker(log));
  simulation.afterTick(() => log.push("after"));
  assertEquals(log, []);
  simulation.step(0);
  assertEquals(log, [], "no Tick ran");
  simulation.step(2);
  assertEquals(log, ["tick:0", "after", "tick:1"]);
  simulation.dispose();
});

Deno.test("callbacks run FIFO; one queued by a callback runs after the next Tick", () => {
  const log: string[] = [];
  const simulation = simulationWith(ticker(log));
  simulation.afterTick(() => {
    log.push("a");
    simulation.afterTick(() => log.push("c"));
  });
  simulation.afterTick(() => log.push("b"));
  simulation.step(2);
  assertEquals(log, ["tick:0", "a", "b", "tick:1", "c"]);
  simulation.dispose();
});

Deno.test("callbacks also run between the catch-up Ticks of advance()", () => {
  const log: string[] = [];
  const simulation: Simulation = simulationWith(
    ticker(log, (tick) => {
      if (tick === 0) simulation.afterTick(() => log.push("after"));
    }),
  );
  simulation.advance(3 / 60);
  assertEquals(log, ["tick:0", "after", "tick:1", "tick:2"]);
  simulation.dispose();
});

Deno.test("structural changes inside a callback apply at once", () => {
  const simulation = simulationWith(ticker([]));
  let sizeInside = -1;
  simulation.afterTick(() => {
    const entity = simulation.world.spawn({ transform: {} });
    sizeInside = simulation.world.size;
    assert(simulation.world.isAlive(entity));
  });
  simulation.step(1);
  assertEquals(sizeInside, 1);
  simulation.dispose();
});

Deno.test('a throwing callback throws TAE1107 as "core.afterTick" under the "throw" policy', () => {
  const log: string[] = [];
  const simulation = simulationWith(ticker(log));
  simulation.afterTick(() => {
    throw new Error("level failed");
  });
  simulation.afterTick(() => log.push("second"));
  const error = assertThrows(() => simulation.step(3)) as ToyArtError;
  assert(isToyArtError(error, "TAE1107"));
  assertEquals(error.details.system, "core.afterTick");
  assertEquals(error.details.phase, "postTick");
  assertEquals(error.details.tick, 0);
  assertEquals(log, ["tick:0"], "the step stopped after the failing callback");
  simulation.step(1);
  assertEquals(log, ["tick:0", "tick:1", "second"], "the rest of the batch stays queued");
  simulation.dispose();
});

Deno.test('a throwing callback logs and pauses under the "pause" policy', () => {
  const logs = captureLogs();
  try {
    const log: string[] = [];
    const simulation = simulationWith(ticker(log), { onSystemError: "pause" });
    simulation.afterTick(() => {
      throw new Error("boom");
    });
    simulation.afterTick(() => log.push("second"));
    simulation.advance(3 / 60);
    assertEquals(log, ["tick:0", "second"], "the pause ends the catch-up");
    assert(simulation.time.paused);
    assertEquals(logs.records.filter((record) => record.code === "TAE1107").length, 1);
    simulation.dispose();
  } finally {
    logs.dispose();
  }
});

Deno.test('a throwing callback is logged at most once per second under the "log" policy', () => {
  const logs = captureLogs();
  try {
    const simulation = simulationWith(ticker([]), { onSystemError: "log" });
    for (let i = 0; i < 3; i++) {
      simulation.afterTick(() => {
        throw new Error("boom");
      });
    }
    simulation.step(1);
    assertEquals(logs.records.filter((record) => record.code === "TAE1107").length, 1);
    assert(!simulation.time.paused);
    simulation.dispose();
  } finally {
    logs.dispose();
  }
});

Deno.test("afterTick() after dispose() throws TAE1111", () => {
  const simulation = simulationWith(ticker([]));
  simulation.dispose();
  const error = assertThrows(() => simulation.afterTick(() => {})) as ToyArtError;
  assert(isToyArtError(error, "TAE1111"));
});
