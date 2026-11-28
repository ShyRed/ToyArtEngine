/**
 * Test helper (not exported by `mod.ts`): a real `style` Resource for a Style Spec, built by a
 * headless simulation with only the style Plugin, so render tests read genuine Style Vectors.
 *
 * @module
 */

import { createSimulation, type Simulation } from "@toyart/core";
import { createStylePlugin, type StyleSpec, type StyleState } from "@toyart/style";

/** A headless simulation with the style Plugin and its `style` Resource. */
export interface StyleFixture {
  readonly simulation: Simulation;
  readonly style: StyleState;
}

/** A simulation whose `style` Resource starts at `spec` (default "diorama"). */
export function styleFixture(spec: StyleSpec = "diorama"): StyleFixture {
  const simulation = createSimulation({ plugins: [createStylePlugin({ style: spec })] });
  return { simulation, style: simulation.world.resource("style") };
}

/** A copy of the Style Vector of `spec`. */
export function styleVectorOf(spec: StyleSpec): Float64Array {
  return styleFixture(spec).style.vector.slice();
}
