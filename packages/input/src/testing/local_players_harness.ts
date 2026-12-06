/**
 * Test harness for the Local Player driver (M20): a Simulation with the input Plugin, slot 0's
 * devices attached through fake targets (`attachDevices`), the driver installed with the same fake
 * gamepads and keyboard, readers for the four Local Player events and a Tick hook. Used by
 * `*_test.ts` only; no browser.
 *
 * @module
 */

import { createSimulation, definePlugin, defineSystem, type World } from "@toyart/core";
import type { InputOptions } from "../default_bindings.ts";
import { attachDevices } from "../devices/attach_devices.ts";
import type { GamepadLike } from "../devices/device_targets.ts";
import { createInputPlugin } from "../input_plugin.ts";
import type { InputRuntime } from "../input_runtime.ts";
import type { LocalPlayerDriver, LocalPlayers } from "../local/local_player_types.ts";
import { installLocalPlayerDriver } from "../../local.ts";
import { FakeActuator, FakeCanvas, FakeEventTarget, FakeGamepad } from "./fakes.ts";

/** Options of {@link createLocalPlayersHarness}. */
export interface LocalPlayersHarnessOptions {
  readonly max?: number;
  readonly joining?: boolean;
  readonly keyboardSplit?: boolean;
  /** Fake pads at indices 0.. (default 3), each with a rumble actuator. */
  readonly pads?: number;
  readonly input?: InputOptions;
  /** Install the driver (default true). */
  readonly driver?: boolean;
}

/** Index of the South face button in the standard mapping. */
export const SOUTH = 0;
/** Index of Start in the standard mapping. */
export const START = 9;

/** A Simulation with local co-op over fake devices. */
export function createLocalPlayersHarness(options: LocalPlayersHarnessOptions = {}) {
  let onTick: ((world: World) => void) | null = null;
  const simulation = createSimulation({
    plugins: [
      createInputPlugin({ ...options.input, devices: "none" }),
      definePlugin({
        name: "harnessTick",
        systems: {
          read: defineSystem({ phase: "tick", run: (world) => onTick?.(world) }),
        },
      }),
    ],
  });
  const world = simulation.world;
  const pads: (FakeGamepad | null)[] = [];
  for (let i = 0; i < (options.pads ?? 3); i++) {
    const pad = new FakeGamepad();
    pad.vibrationActuator = new FakeActuator();
    pads.push(pad);
  }
  const getGamepads = (): readonly (GamepadLike | null)[] => pads;
  const keyboard = new FakeEventTarget();
  const pointer = new FakeCanvas();
  const detachDevices = attachDevices(world, {
    keyboard,
    pointer,
    overlay: null,
    getGamepads,
    isTouchDevice: false,
  });
  const driver: LocalPlayerDriver | null = options.driver === false
    ? null
    : installLocalPlayerDriver(
      world,
      {
        max: options.max ?? 4,
        joining: options.joining ?? true,
        keyboardSplit: options.keyboardSplit ?? true,
        devices: { getGamepads, keyboard, pointer },
      },
    );
  const local: LocalPlayers = world.resource("localPlayers");
  const events = {
    joined: world.events.reader("localPlayerJoined"),
    left: world.events.reader("localPlayerLeft"),
    lost: world.events.reader("localPlayerDeviceLost"),
    restored: world.events.reader("localPlayerDeviceRestored"),
  };
  return {
    simulation,
    world,
    pads,
    keyboard,
    pointer,
    driver,
    local,
    events,
    detachDevices,
    /** Slot 0's Input (the `input` Resource). */
    get input(): InputRuntime {
      return world.resource("input") as InputRuntime;
    },
    /** One Frame with `ticks` Ticks (0: input phase and frame phases only). */
    step(ticks = 0): void {
      simulation.step(ticks);
    },
    /** Runs `read` inside the next Tick (one Frame with one Tick) and returns its result. */
    tick<T>(read: (world: World) => T): T {
      let result: T | undefined;
      onTick = (w) => {
        result = read(w);
      };
      try {
        simulation.step(1);
      } finally {
        onTick = null;
      }
      return result as T;
    },
    /** Sets a hook that runs in every Tick until cleared with null. */
    everyTick(hook: ((world: World) => void) | null): void {
      onTick = hook;
    },
    /** Presses (or releases) a button on fake pad `index`. */
    button(index: number, button: number, pressed: boolean): void {
      pads[index]!.set(button, pressed);
    },
    /** Presses a button on pad `index` for one Frame, then releases it for one Frame. */
    tapPad(index: number, button = SOUTH): void {
      pads[index]!.set(button, true);
      simulation.step(0);
      pads[index]!.set(button, false);
      simulation.step(0);
    },
    /** Dispatches a keydown (and nothing else) on the fake window. */
    keyDown(code: string): void {
      keyboard.dispatch("keydown", { code });
    },
    /** Dispatches a keyup on the fake window. */
    keyUp(code: string): void {
      keyboard.dispatch("keyup", { code });
    },
  };
}
