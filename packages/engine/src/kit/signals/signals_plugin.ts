/**
 * Plugin "kitSignals" (M16 contract §7): Signals and logic wiring: switches, plates, timers, gates
 * and movers.
 *
 * | System                 | Phase    | Work                                                         |
 * | ---------------------- | -------- | ------------------------------------------------------------ |
 * | `kitSignals.movers`    | tick     | moves `signalMover` Entities (before physics)                |
 * | `kitSignals.evaluate`  | postTick | plates, switches (`interacted`), timers, gates → `signals`   |
 *
 * Resource `signals`: the named booleans of the current Level (cleared on a Level load).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import {
  PressurePlate,
  SignalGate,
  SignalMover,
  SignalSwitch,
  SignalTimer,
} from "../kit_components.ts";
import { SignalChanged } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";
import { signalMoverSystem } from "./signal_mover.ts";
import { evaluateSignalsSystem } from "./signal_sources.ts";
import { SignalsResource } from "./signals_resource.ts";
import { disposeSignalsRuntime, signalsRuntimeOf } from "./signals_state.ts";

/** Plugin "kitSignals": Signals and logic wiring: switches, plates, timers, gates and movers. */
export function createSignalsPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitSignals",
    doc: "Signals and logic wiring: switches, plates, timers, gates and movers.",
    components: [SignalSwitch, PressurePlate, SignalTimer, SignalGate, SignalMover],
    resources: [SignalsResource],
    events: [SignalChanged],
    systems: { movers: signalMoverSystem, evaluate: evaluateSignalsSystem },
    setup(world) {
      signalsRuntimeOf(world).interacted.attach(world);
      return () => disposeSignalsRuntime(world);
    },
  });
}
