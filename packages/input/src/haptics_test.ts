import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import {
  captureLogs,
  createSimulation,
  definePlugin,
  defineSystem,
  isToyArtError,
  type Plugin,
  setLogLevel,
  type ToyArtError,
} from "@toyart/core";
import { attachDevices } from "./devices/attach_devices.ts";
import type { GamepadLike } from "./devices/device_targets.ts";
import { HAPTIC_PRESETS, type HapticPattern, type HapticPreset } from "./haptics.ts";
import { createInputPlugin } from "./input_plugin.ts";
import type { InputRuntime } from "./input_state.ts";
import { FakeActuator, FakeCanvas, FakeEventTarget, FakeGamepad } from "./testing/fakes.ts";

function thrown(fn: () => unknown): ToyArtError {
  const error = assertThrows(fn);
  assert(isToyArtError(error), String(error));
  return error;
}

/**
 * A Simulation with the input Plugin and devices attached through fake targets: one gamepad with a
 * rumble actuator (index 0) and a navigator.vibrate spy. `plugins` add game Systems.
 */
function setup(options: { vibrate?: boolean; plugins?: readonly Plugin[] } = {}) {
  const simulation = createSimulation({
    plugins: [createInputPlugin({ devices: "none" }), ...(options.plugins ?? [])],
  });
  const world = simulation.world;
  const pad = new FakeGamepad();
  pad.vibrationActuator = new FakeActuator();
  const pads: (GamepadLike | null)[] = [pad];
  const vibrations: number[] = [];
  const detach = attachDevices(world, {
    keyboard: new FakeEventTarget(),
    pointer: new FakeCanvas(),
    overlay: null,
    getGamepads: () => pads,
    isTouchDevice: false,
    vibrate: options.vibrate === false ? undefined : (ms: number) => {
      vibrations.push(ms);
      return true;
    },
  });
  const input = world.resource("input") as InputRuntime;
  const haptics = world.resource("haptics");
  /** Make the gamepad the last-used device (a button press polled in one Frame). */
  const useGamepad = () => {
    pad.set(0, true);
    simulation.step(0);
    pad.set(0, false);
    simulation.step(0);
  };
  return {
    simulation,
    input,
    haptics,
    pad,
    pads,
    actuator: pad.vibrationActuator,
    vibrations,
    detach,
    useGamepad,
  };
}

/** A Plugin whose tick System plays `effect` every Tick. */
function playEveryTick(effect: HapticPreset | HapticPattern): Plugin {
  return definePlugin({
    name: "rumbler",
    systems: {
      rumble: defineSystem({
        phase: "tick",
        run(world) {
          world.resource("haptics").play(effect);
        },
      }),
    },
  });
}

Deno.test("haptics: the strongest request of a Frame plays once on the last-used gamepad, scaled by intensity", () => {
  const t = setup();
  t.useGamepad();
  assertEquals(t.input.device, "gamepad");
  t.haptics.intensity = 0.5;
  t.haptics.play("tick");
  t.haptics.play("thud");
  t.haptics.play("buzz");
  assertEquals(t.actuator.effects.length, 0, "play() only queues");
  t.simulation.step(1);
  assertEquals(t.actuator.effects.length, 1);
  const effect = t.actuator.effects[0];
  assertEquals([effect.type, effect.duration], ["dual-rumble", HAPTIC_PRESETS.thud.durationMs]);
  assertAlmostEquals(effect.strong, 0.4, 1e-12);
  assertAlmostEquals(effect.weak, 0.15, 1e-12);
  t.simulation.step(1);
  assertEquals(t.actuator.effects.length, 1, "the queue was cleared");
  assertEquals(t.vibrations, [], "gamepad device: no navigator.vibrate");
  t.detach();
  t.simulation.dispose();
});

Deno.test("haptics: step(600) with a play in every Tick makes exactly one device call", () => {
  const t = setup({ plugins: [playEveryTick("tick")] });
  t.useGamepad();
  t.simulation.step(600);
  assertEquals(t.actuator.effects.length, 1);
  t.detach();
  t.simulation.dispose();
});

Deno.test("haptics: equal strength goes to the latest request", () => {
  const t = setup();
  t.useGamepad();
  t.haptics.play({ strong: 0.5, weak: 0.5, durationMs: 100 });
  t.haptics.play({ strong: 0.2, weak: 0.8, durationMs: 200 });
  t.haptics.play({ strong: 0.1, weak: 0.1, durationMs: 300 });
  t.simulation.step(0);
  assertEquals(t.actuator.effects.map((e) => e.duration), [200]);
  t.detach();
  t.simulation.dispose();
});

Deno.test("haptics: a full queue (16) keeps the strongest requests", () => {
  const t = setup();
  t.useGamepad();
  for (let i = 0; i < 20; i++) t.haptics.play({ strong: 0.1, weak: 0, durationMs: 10 + i });
  t.haptics.play("thud");
  for (let i = 0; i < 20; i++) t.haptics.play({ strong: 0, weak: 0.2, durationMs: 50 });
  t.simulation.step(0);
  assertEquals(t.actuator.effects.map((e) => e.duration), [HAPTIC_PRESETS.thud.durationMs]);
  t.detach();
  t.simulation.dispose();
});

Deno.test("haptics on touch: navigator.vibrate(durationMs) only from a scaled strength of 0.25", () => {
  const t = setup();
  t.input.noteDevice("touch");
  t.haptics.play("thud");
  t.simulation.step(0);
  t.haptics.play("tick");
  t.simulation.step(0);
  assertEquals(t.vibrations, [120, 40]);
  t.haptics.intensity = 0.5; // tick: max(0, 0.225) < 0.25
  t.haptics.play("tick");
  t.simulation.step(0);
  assertEquals(t.vibrations, [120, 40]);
  assertEquals(t.actuator.effects.length, 0, "touch device: no gamepad rumble");
  t.detach();
  t.simulation.dispose();
});

Deno.test("haptics: keyboard and mouse or no device used yet dispatch nothing", () => {
  const t = setup();
  t.haptics.play("thud");
  t.simulation.step(0);
  t.input.noteDevice("keyboardMouse");
  t.haptics.play("thud");
  t.simulation.step(0);
  assertEquals([t.actuator.effects.length, t.vibrations.length], [0, 0]);
  t.detach();
  t.simulation.dispose();
});

Deno.test("haptics: muted drops play() (no lastPlay, no device call); intensity 0 makes no device call", () => {
  const t = setup();
  t.useGamepad();
  t.haptics.muted = true;
  t.haptics.play("thud");
  t.simulation.step(1);
  assertEquals(t.haptics.lastPlay, null);
  assertEquals(t.actuator.effects.length, 0);
  t.haptics.muted = false;
  t.haptics.intensity = 0;
  t.haptics.play("buzz");
  t.simulation.step(1);
  assertEquals(t.haptics.lastPlay?.effect, "buzz");
  assertEquals(t.actuator.effects.length, 0);
  t.detach();
  t.simulation.dispose();
});

Deno.test("haptics headless: supported is false, play() records lastPlay and never throws", () => {
  const simulation = createSimulation({
    plugins: [
      createInputPlugin({ devices: "none" }),
      playEveryTick({ strong: 1, weak: 1, durationMs: 5000 }),
    ],
  });
  const haptics = simulation.world.resource("haptics");
  assertEquals(haptics.supported, false);
  simulation.step(3);
  assertEquals(haptics.lastPlay, { effect: "custom", tick: 2, slot: null });
  haptics.stop();
  simulation.dispose();
});

Deno.test("haptics.supported: navigator.vibrate or a connected pad with an actuator", () => {
  const withVibrate = setup();
  assert(withVibrate.haptics.supported);
  withVibrate.detach();
  assertEquals(withVibrate.haptics.supported, false, "detached");
  withVibrate.simulation.dispose();

  const padOnly = setup({ vibrate: false });
  assert(padOnly.haptics.supported);
  padOnly.pad.vibrationActuator = null;
  assertEquals(padOnly.haptics.supported, false, "no actuator, no vibrate");
  padOnly.haptics.play("thud");
  padOnly.useGamepad();
  padOnly.simulation.step(0); // no actuator: nothing to call, nothing thrown
  padOnly.detach();
  padOnly.simulation.dispose();
});

Deno.test("haptics.lastPlay: the effect name ('custom' for patterns) and time.tick of the play", () => {
  const t = setup({ plugins: [playEveryTick("buzz")] });
  assertEquals(t.haptics.lastPlay, null);
  t.simulation.step(5);
  assertEquals(t.haptics.lastPlay, { effect: "buzz", tick: 4, slot: null });
  t.haptics.play({ strong: 0.1, weak: 0.1, durationMs: 1 });
  assertEquals(t.haptics.lastPlay, { effect: "custom", tick: 5, slot: null });
  t.detach();
  t.simulation.dispose();
});

Deno.test("haptics.stop(): drops the queue and resets a running gamepad effect", () => {
  const t = setup();
  t.useGamepad();
  t.haptics.play("buzz");
  t.simulation.step(0);
  t.haptics.play("thud");
  t.haptics.stop();
  t.simulation.step(0);
  assertEquals(t.actuator.effects.length, 1);
  assertEquals(t.actuator.resets, 1);
  t.input.noteDevice("touch");
  t.haptics.play("thud");
  t.simulation.step(0);
  t.haptics.stop();
  assertEquals(t.vibrations, [120, 0], "vibrate(0) cancels a touch vibration");
  t.detach();
  t.simulation.dispose();
});

Deno.test("haptics: a rejected playEffect is swallowed with one debug log", async () => {
  setLogLevel("input", "debug");
  const logs = captureLogs();
  try {
    const t = setup();
    t.useGamepad();
    t.actuator.rejectWith = new Error("not allowed");
    for (let i = 0; i < 3; i++) {
      t.haptics.play("thud");
      t.simulation.step(0);
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    const debug = logs.records.filter((r) => r.level === "debug" && r.category === "input");
    assertEquals(debug.length, 1);
    assert(debug[0].message.includes("rejected"), debug[0].message);
    t.detach();
    t.simulation.dispose();
  } finally {
    logs.dispose();
    setLogLevel("input", "info");
  }
});

Deno.test("TAE3008: unknown presets, invalid patterns and intensity outside 0..1", () => {
  const t = setup();
  const invalid: unknown[] = [
    "boom",
    null,
    { strong: 1.5, weak: 0, durationMs: 10 },
    { strong: 0, weak: -0.1, durationMs: 10 },
    { strong: 0, weak: 0, durationMs: 0 },
    { strong: 0, weak: 0, durationMs: 5001 },
    { strong: Number.NaN, weak: 0, durationMs: 10 },
    { strong: 0.5, weak: 0.5 },
  ];
  for (const effect of invalid) {
    assertEquals(
      thrown(() => t.haptics.play(effect as never)).code,
      "TAE3008",
      JSON.stringify(effect),
    );
  }
  assertEquals(t.haptics.lastPlay, null);
  for (const intensity of [-0.1, 1.1, Number.NaN]) {
    assertEquals(thrown(() => (t.haptics.intensity = intensity)).code, "TAE3008");
  }
  assertEquals(t.haptics.intensity, 1);
  t.haptics.play({ strong: 0, weak: 1, durationMs: 5000 });
  t.detach();
  t.simulation.dispose();
});

Deno.test("haptics play on the gamepad used last", () => {
  const t = setup();
  const other = new FakeGamepad();
  other.vibrationActuator = new FakeActuator();
  t.pads.push(other);
  other.set(1, true);
  t.simulation.step(0);
  t.haptics.play("tick");
  t.simulation.step(0);
  assertEquals([t.actuator.effects.length, other.vibrationActuator.effects.length], [0, 1]);
  t.useGamepad();
  t.haptics.play("tick");
  t.simulation.step(0);
  assertEquals([t.actuator.effects.length, other.vibrationActuator.effects.length], [1, 1]);
  t.detach();
  t.simulation.dispose();
});
