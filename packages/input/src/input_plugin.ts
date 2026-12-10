/**
 * Plugin "input": Resources `input`, `localPlayers` and `haptics`, the Local Player events, Systems `input.poll` (phase input),
 * `input.latch` (preTick) and `input.haptics` (postRender).
 *
 * @module
 */

import { definePlugin, defineResource, defineSystem, type Plugin, type World } from "@toyart/core";
import { describeValue } from "./bindings.ts";
import type { InputOptions } from "./default_bindings.ts";
import { HapticsResource } from "./haptics.ts";
import { hapticsSystem } from "./haptics_system.ts";
import { inputErrors } from "./input_errors.ts";
import { InputRuntime } from "./input_runtime.ts";
import { LOCAL_PLAYER_EVENTS } from "./local/local_player_events.ts";
import {
  LocalPlayersResourceDefinition,
  localPlayersRuntime,
} from "./local/local_players_resource.ts";
import { resolveInputOptions } from "./resolve_input_options.ts";
import { loadInputRecordingCode } from "./recording/recording_loader.ts";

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
    localPlayersRuntime(world).driver?.pollFrame();
  },
});

const latch = defineSystem({
  phase: "preTick",
  doc:
    "Latches this Tick's input: Tick edges from every transition since the previous latch; counts injection Ticks.",
  run(world) {
    inputRuntime(world).latchTick();
    localPlayersRuntime(world).driver?.latchTick();
  },
});

/**
 * Plugin "input": Resources `input`, `localPlayers` and `haptics`, the Local Player events, Systems `input.poll` (phase input),
 * `input.latch` (preTick) and `input.haptics` (postRender).
 *
 * The options are merged over {@link defaultInputOptions} and validated here, so `createGame`
 * throws before anything runs: TAE3002 (unknown Binding), TAE3003 (dimension mismatch), TAE3005
 * (malformed option, including Binding Presets) or TAE3011 (inconsistent Binding Contexts), each
 * listing every problem found. The Resource owns the Binding Context stack (`input.contexts`) and
 * the rebinding control (`input.bindings`, M05 contract §8). `devices: "none"` (headless) means only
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
    // corePlugin registers (and creates) the time Resource first.
    create: (world: World) => new InputRuntime(world, resolved, world.resource("time")),
  });
  // M22 §2.3: the Input Recording code loads on demand; the fetch starts now and the Plugin load
  // awaits it, so recording and replay are synchronous once game.start() resolves.
  void loadInputRecordingCode().catch(() => {}); // the Plugin load reports a failure
  return definePlugin({
    name: "input",
    doc: "Device-independent Actions and Axes, Tick latching, injection and haptics.",
    // localPlayers after input: its slot 0 is the input Resource.
    resources: [InputResource, LocalPlayersResourceDefinition, HapticsResource],
    events: LOCAL_PLAYER_EVENTS,
    systems: { poll, latch, haptics: hapticsSystem },
    load: async () => {
      await loadInputRecordingCode();
    },
  });
}
