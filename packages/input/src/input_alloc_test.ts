/**
 * PERF-05 allocation gate for input (`deno task test:alloc`, §14.3): `step(1)` with an injected
 * Axis and Action, read by a tick System; and `step(1)` while the device-facing side reports
 * buttons, sticks and deltas every Frame, as the adapters do. Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored under plain `deno test`.
 *
 * @module
 */

import { assert } from "@std/assert";
import { createSimulation, definePlugin, defineSystem } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { createInputPlugin } from "./input_plugin.ts";
import { getGameInput, type InputRuntime } from "./input_state.ts";
import { createLocalPlayersHarness } from "./testing/local_players_harness.ts";

// Warm-ups are longer than the 200 of §14.3: in a fresh isolate V8 still tiers functions up
// (Maglev, then TurboFan) for a while, and the compilers' allocations land on the measured heap
// (~600 KB for step(1); the device scenario needs tens of thousands of runs before it settles).
// The gate is about the steady state; compiler output is not counted (see allocation_gate.ts).
const STEP_WARMUP = 2_000;
const DEVICE_WARMUP = 100_000;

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
  ignore: !canMeasureAllocation,
  async fn() {
    const { simulation, sink } = inputSimulation();
    const input = getGameInput(simulation.world);
    input.setAxis("move", { x: 1, y: 0 });
    input.press("jump");
    try {
      await assertNoAllocation({
        label: "step(1)",
        warmUp: STEP_WARMUP,
        iteration: () => simulation.step(1),
      });
    } finally {
      simulation.dispose();
    }
    assert(sink.value !== 0, "the System read the injected input");
  },
});

Deno.test({
  name: "device reports, poll, latch and reads do not allocate in step(1)",
  ignore: !canMeasureAllocation,
  async fn() {
    const { simulation, sink } = inputSimulation();
    // The device-facing side, as the adapters drive it.
    const devices = simulation.world.resource("input") as InputRuntime;
    const state = { flip: false };
    try {
      await assertNoAllocation({
        label: "devices + step(1)",
        warmUp: DEVICE_WARMUP,
        iteration: () => {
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
        },
      });
    } finally {
      simulation.dispose();
    }
    assert(sink.value !== 0, "the System read the device input");
  },
});

/** A Simulation whose tick System reads every modifier and tickDevice, and consumes a press. */
function modifierSimulation() {
  const sink = { count: 0, held: 0 };
  const reader = definePlugin({
    name: "modifierReader",
    systems: {
      read: defineSystem({
        phase: "tick",
        run(world) {
          const input = world.resource("input");
          if (input.pressedWithin("jump", 0.12)) {
            sink.count += 1;
            input.consume("jump");
          }
          if (input.heldFor("jump") > 0) sink.held += 1;
          if (input.tapped("jump")) sink.count += 1;
          if (input.doubleTapped("jump")) sink.count += 1;
          if (input.chordPressed("jump", "dash", "interact")) sink.count += 1;
          if (input.tickDevice === "keyboardMouse") sink.count += 1;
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
  name: "modifiers, consume and tickDevice do not allocate in step(1)",
  ignore: !canMeasureAllocation,
  async fn() {
    const { simulation, sink } = modifierSimulation();
    const devices = simulation.world.resource("input") as InputRuntime;
    devices.noteDevice("keyboardMouse");
    const state = { tick: 0 };
    try {
      await assertNoAllocation({
        label: "modifiers + step(1)",
        warmUp: DEVICE_WARMUP,
        iteration: () => {
          // Taps, double taps, holds and chords on a fixed pattern.
          state.tick = (state.tick + 1) % 24;
          devices.setButton("Space", state.tick % 3 === 0 || state.tick > 16);
          devices.setButton("ShiftLeft", state.tick > 18);
          devices.setButton("KeyE", state.tick > 19);
          simulation.step(1);
        },
      });
    } finally {
      simulation.dispose();
    }
    assert(sink.count !== 0 && sink.held !== 0, "the System read the modifiers");
  },
});

Deno.test({
  name: "local co-op: polling and latching two pads and two Inputs do not allocate in step(1)",
  ignore: !canMeasureAllocation,
  async fn() {
    const t = createLocalPlayersHarness({ max: 3 });
    t.tapPad(0);
    t.tapPad(1);
    assert(t.local.count === 2, "Player 2 joined on pad 1");
    const sink = { value: 0 };
    t.everyTick(() => {
      if (t.input.held("jump")) sink.value += 1;
      if (t.local.input(1)!.held("jump")) sink.value += 1;
    });
    const pad0 = t.pads[0]!;
    const south0 = pad0.buttons[0];
    const south1 = t.pads[1]!.buttons[0];
    const state = { flip: false };
    try {
      await assertNoAllocation({
        label: "local co-op step(1)",
        warmUp: DEVICE_WARMUP,
        iteration: () => {
          state.flip = !state.flip;
          south0.pressed = state.flip;
          south1.pressed = !state.flip;
          pad0.axes[0] = state.flip ? 1 : 0;
          t.step(1);
        },
      });
    } finally {
      t.everyTick(null);
      t.simulation.dispose();
    }
    assert(sink.value !== 0, "the System read both Players' input");
  },
});
