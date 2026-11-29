/**
 * Bench of `animation.animator` (M04 §17.5): 100 animated Entities on one blend layer; budget
 * ≤ 0.25 ms per Tick (the whole step, so the figure includes the fixture's drive System).
 *
 * @module
 */

import { simulationWithAnimatedToys } from "./animator_perf_fixture.ts";

const sim = simulationWithAnimatedToys(100);
sim.step(600);

Deno.bench("animation.animator: step(1) with 100 animated toys", () => {
  sim.step(1);
});
