/**
 * PERF-05 bench for `animation.feel` (M03 contract §16.5: 200 Entities with every feel Component,
 * budget ≤ 0.1 ms per Tick for the System). Report only (`deno task bench`): the System's cost is
 * the difference between the two benches (the rest of `step(1)` is the fixture and the schedule).
 *
 * @module
 */

import { simulationWith200FeelToys } from "./feel_perf_fixture.ts";

const withFeel = simulationWith200FeelToys();
withFeel.step(5_000);
const withoutFeel = simulationWith200FeelToys();
withoutFeel.setSystemEnabled("animation.feel", false);
withoutFeel.step(5_000);

Deno.bench("animation.feel: step(1), 200 feel toys", { group: "feel", baseline: false }, () => {
  withFeel.step(1);
});

Deno.bench("animation.feel: step(1) with animation.feel disabled", {
  group: "feel",
  baseline: true,
}, () => {
  withoutFeel.step(1);
});
