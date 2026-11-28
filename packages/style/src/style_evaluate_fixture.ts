/**
 * Shared fixture of the `style.evaluate` allocation gate and bench (M03 contract §16.5, §16.6):
 * a Simulation with 8 pushed layers that keep fading, 4 Style Zones the anchor moves through, and
 * a base transition long enough to run through every measured window.
 *
 * @module
 */

import type { Simulation } from "@toyart/core";
import { styleTestSimulation } from "./style_test_simulation.ts";

/** The fixture and its per-Tick step. */
export interface StyleEvaluateFixture {
  readonly simulation: Simulation;
  /** Moves the anchor, then runs one Tick. Allocation-free. */
  readonly step: () => void;
}

/** Long enough that nothing finishes during warm-up plus the measured windows. */
const LONG_S = 10_000;

/** Builds the fixture (allocates; call once). */
export function styleEvaluateFixture(): StyleEvaluateFixture {
  const layers = {
    meadowWarm: { lighting: { key: { intensity: 2.8 } }, post: { grade: { temperature: 0.08 } } },
    caveDark: { lighting: { key: { intensity: 1.2 } }, fog: { maxOpacity: 0.5, color: "ink" } },
  };
  const { simulation, style } = styleTestSimulation({ layers });
  const world = simulation.world;
  for (let i = 0; i < 4; i++) {
    world.spawn({
      transform: { position: { x: i * 12, y: 0, z: 0 } },
      styleZone: {
        shape: i % 2 === 0 ? "box" : "sphere",
        size: { x: 10, y: 10, z: 10 },
        falloff: 4,
        style: i % 2 === 0 ? "meadowWarm" : "caveDark",
        priority: i,
      },
    });
  }
  const player = world.spawn({ transform: {}, styleAnchor: {} });
  style.transition("storybook", { durationS: LONG_S, ease: "easeInOutSine" });
  for (let i = 0; i < 8; i++) {
    style.push(
      i % 2 === 0
        ? { palette: "storybook/twilight" }
        : { post: { grain: 0.01 * i }, rim: { color: "cream" } },
      { blendIn: { durationS: LONG_S, ease: "linear" }, weight: 0.5 + i * 0.05 },
    );
  }
  // Anchor x in a typed array: a double in a closure variable would allocate per Tick.
  const anchorX = new Float64Array(1);
  const position = player.transform.position;
  return {
    simulation,
    step() {
      anchorX[0] = anchorX[0] >= 50 ? -10 : anchorX[0] + 0.25;
      position.x = anchorX[0];
      simulation.step(1);
    },
  };
}
