/**
 * Test helper (not exported by `mod.ts`): the resolved Style Vector of a style spec, through the
 * real style Plugin, so the pure post, sky, fog and camera parameter tests read shipped data.
 *
 * @module
 */

import { createSimulation } from "@toyart/core";
import { createStylePlugin, type StyleSpec } from "@toyart/style";

/** A copy of the Style Vector `createStylePlugin({ style: spec })` resolves. */
export function styleVectorOf(spec: StyleSpec): Float64Array {
  const sim = createSimulation({ plugins: [createStylePlugin({ style: spec })] });
  return Float64Array.from(sim.world.resource("style").vector);
}
