/**
 * PERF-05 allocation gate for input (`deno task test:alloc`, §14.3): `step(1)` with an injected
 * Axis and Action, read by a tick System; and `step(1)` while the device-facing side reports
 * buttons, sticks and deltas every Frame, as the adapters do. Runs only with
 * `--v8-flags=--expose-gc`; ignored under plain `deno test`.
 *
 * @module
 */

import { assert } from "@std/assert";
import { createSimulation, definePlugin, defineSystem } from "@toyart/core";
import { createInputPlugin } from "./input_plugin.ts";
import { getGameInput, type InputRuntime } from "./input_state.ts";

/** `gc` exists only with --expose-gc. */
const gc = (globalThis as { gc?: () => void }).gc;

// Warm-ups are longer than the 200 of §14.3: in a fresh isolate V8 still tiers functions up
// (Maglev, then TurboFan) during a window that starts after 200 runs, and the compilers'
// allocations land on the measured heap (~600 KB for step(1); the device scenario
// needs tens of thousands of runs before it settles). The gate is about the steady state.
const STEP_WARMUP = 2_000;
const DEVICE_WARMUP = 100_000;
const ITERATIONS = 1_000;
const ALLOCATION_LIMIT = 8 * 1024;
const GROWTH_LIMIT = 64 * 1024;

/** The §14.3 procedure: warm up, gc, run, compare heapUsed before/after, gc, compare again. */
function assertNoAllocation(label: string, warmup: number, iteration: () => void): void {
  for (let i = 0; i < warmup; i++) iteration();
  gc!();
  const h0 = Deno.memoryUsage().heapUsed;
  for (let i = 0; i < ITERATIONS; i++) iteration();
  const h1 = Deno.memoryUsage().heapUsed;
  gc!();
  const h2 = Deno.memoryUsage().heapUsed;
  assert(h1 - h0 < ALLOCATION_LIMIT, `${label}: allocated ${h1 - h0} bytes in ${ITERATIONS} runs`);
  assert(h2 - h0 < GROWTH_LIMIT, `${label}: heap grew ${h2 - h0} bytes after GC`);
}

/** A Simulation with the input Plugin and a tick System that reads every kind of input value. */
function inputSimulation() {
  // An object field, not a captured `let`: writing a double into a closure slot boxes it each time.
  const sink = { value: 0, last: { x: 0, y: 0 } };
  const reader = definePlugin({
    name: "reader",
    systems: {
      read: defineSystem({
        phase: "tick",
        run(world) {
          const input = world.resource("input");
          const move = input.axis("move");
          sink.last = input.axis("look");
          if (input.pressed("jump")) sink.value += 1;
          if (input.held("jump")) sink.value += input.value("jump");
          if (input.released("interact")) sink.value -= 1;
          sink.value += move.x + move.y + input.axis("zoom");
        },
      }),
    },
  });
  const simulation = createSimulation({
    plugins: [createInputPlugin({ devices: "none" }), reader],
  });
  return { simulation, sink };
}

Deno.test({
  name: "input reads and injection do not allocate in step(1)",
  ignore: typeof gc !== "function",
  fn() {
    const { simulation, sink } = inputSimulation();
    const input = getGameInput(simulation.world);
    input.setAxis("move", { x: 1, y: 0 });
    input.press("jump");
    try {
      assertNoAllocation("step(1)", STEP_WARMUP, () => simulation.step(1));
    } finally {
      simulation.dispose();
    }
    assert(sink.value !== 0, "the System read the injected input");
  },
});

Deno.test({
  name: "device reports, poll, latch and reads do not allocate in step(1)",
  ignore: typeof gc !== "function",
  fn() {
    const { simulation, sink } = inputSimulation();
    // The device-facing side, as the adapters drive it.
    const devices = simulation.world.resource("input") as InputRuntime;
    const state = { flip: false };
    try {
      assertNoAllocation("devices + step(1)", DEVICE_WARMUP, () => {
        state.flip = !state.flip;
        // Whole numbers only: V8 boxes a fractional number that a call it does not inline returns
        // (a 1D axis() read), or that a System loads from a field (move.x), into a fresh 16 bytes.
        // That cost belongs to the reading code (it holds for Component fields too); the input
        // runtime itself stores everything in place (Float64Array, reused Vec2s).
        devices.setButton("Space", state.flip);
        devices.setButton("KeyW", state.flip);
        devices.setButton("KeyD", !state.flip);
        devices.setVector("Gamepad.LeftStick", 0, state.flip ? 1 : -1);
        devices.addDelta2d("Mouse.Delta", 3, -2);
        devices.addDelta1d("Mouse.Wheel", 1);
        simulation.step(1);
      });
    } finally {
      simulation.dispose();
    }
    assert(sink.value !== 0, "the System read the device input");
  },
});
