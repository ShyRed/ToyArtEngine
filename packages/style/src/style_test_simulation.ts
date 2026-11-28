/**
 * Test helper (not exported from mod.ts): a headless 60 Hz core Simulation with only the style
 * Plugin, for tests of `style.evaluate`, Style Zones, debug draw and the allocation gate.
 *
 * @module
 */

import { createSimulation, type Simulation, type SimulationOptions } from "@toyart/core";
import { createStylePlugin, type StylePluginOptions } from "./style_plugin.ts";
import type { StyleState } from "./style_state.ts";

/** The Simulation and its `style` Resource. */
export interface StyleTestSimulation {
  readonly simulation: Simulation;
  readonly style: StyleState;
}

/** A Simulation with the style Plugin (plus `extra` options, e.g. more Plugins or debugDraw). */
export function styleTestSimulation(
  options: StylePluginOptions = {},
  extra: Omit<SimulationOptions, "plugins"> & { readonly plugins?: SimulationOptions["plugins"] } =
    {},
): StyleTestSimulation {
  const simulation = createSimulation({
    ...extra,
    plugins: [createStylePlugin(options), ...(extra.plugins ?? [])],
  });
  return { simulation, style: simulation.world.resource("style") };
}
