/**
 * Plugin "input": Resource `input`, Systems `input.poll` (phase input) and `input.latch` (preTick).
 *
 * @module
 */

import { definePlugin, defineResource, defineSystem, type Plugin, type World } from "@toyart/core";
import { describeValue } from "./bindings.ts";
import type { InputOptions } from "./default_bindings.ts";
import { inputErrors } from "./input_errors.ts";
import { InputRuntime } from "./input_state.ts";
import { resolveInputOptions } from "./resolve_input_options.ts";

/** The runtime behind the World's `input` Resource (one Map lookup, no allocation). */
function inputRuntime(world: World): InputRuntime {
  return world.resource("input") as InputRuntime;
}

const poll = defineSystem({
  phase: "input",
  doc:
    "Reads device state (gamepads are polled here), computes Frame edges and values, applies injections.",
  run(world) {
    inputRuntime(world).pollFrame();
  },
});

const latch = defineSystem({
  phase: "preTick",
  doc:
    "Latches this Tick's input: Tick edges from every transition since the previous latch; counts injection Ticks.",
  run(world) {
    inputRuntime(world).latchTick();
  },
});

/**
 * Plugin "input": Resource `input`, Systems `input.poll` (phase input) and `input.latch` (preTick).
 *
 * The options are merged over {@link defaultInputOptions} and validated here, so `createGame`
 * throws before anything runs: TAE3002 (unknown Binding), TAE3003 (dimension mismatch) or TAE3005
 * (malformed option), each listing every problem found. `devices: "none"` (headless) means only
 * injection drives input; `"browser"` means the engine calls `attachDevices` in `start()`.
 */
export function createInputPlugin(
  options: InputOptions & { readonly devices: "browser" | "none" },
): Plugin {
  const devices: unknown = options.devices;
  if (devices !== "browser" && devices !== "none") {
    throw inputErrors.invalidInputOption({
      option: "devices",
      value: describeValue(devices),
      expected: '"browser" or "none"',
    });
  }
  const resolved = resolveInputOptions(options);
  const InputResource = defineResource("input", {
    doc: "Action and Axis state for this Game: Tick-latched in Tick phases, per Frame otherwise.",
    create: (world: World) => new InputRuntime(world, resolved),
  });
  return definePlugin({
    name: "input",
    doc: "Device-independent Actions and Axes, Tick latching and injection.",
    resources: [InputResource],
    systems: { poll, latch },
  });
}
