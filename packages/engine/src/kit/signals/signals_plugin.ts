/**
 * Plugin "kitSignals" (M16 contract §7): Signals and logic wiring: switches, plates, timers, gates and movers.
 *
 * Seeded with the feature's Components and events; stream A adds its Resources and Systems
 * (System names `kitSignals.<name>`).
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

/** Plugin "kitSignals": Signals and logic wiring: switches, plates, timers, gates and movers. */
export function createSignalsPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitSignals",
    doc: "Signals and logic wiring: switches, plates, timers, gates and movers.",
    components: [SignalSwitch, PressurePlate, SignalTimer, SignalGate, SignalMover],
    events: [SignalChanged],
  });
}
