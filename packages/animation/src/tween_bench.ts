/**
 * PERF-05 bench (report only, `deno task bench`): `animation.tweens` advancing 1,000 tweens (§14.3).
 *
 * @module
 */

import { simulationWith1000Tweens } from "./tween_perf_fixture.ts";

const sim = simulationWith1000Tweens();
sim.step(1); // start every tween, so the bench measures steady-state advancing

Deno.bench({
  name: "simulation.step(1) with 1,000 running tweens",
  fn() {
    sim.step(1);
  },
});
