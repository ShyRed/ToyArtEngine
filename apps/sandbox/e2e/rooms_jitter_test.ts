/**
 * The smoothness rules of the `--clients 2` exit criterion (M09 §15.1) on synthetic samples: a
 * steady walk passes; a step back, a burst step and a copy that never moves fail; dropped Ticks
 * and the stop after `until` are not judged as jitter.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { type CopySample, JITTER_STEP_FACTOR, jitterProblems } from "./rooms_jitter.ts";

/** A copy walking `stepM` per Tick, one sample per Tick of 50 ms, from x = 0. */
function steadyWalk(ticks: number, stepM = 0.25): CopySample[] {
  return Array.from({ length: ticks }, (_, tick) => ({
    at: tick * 50,
    tick,
    dropped: 0,
    x: tick * stepM,
  }));
}

Deno.test("a steady walk has no problems and reports the distance travelled", () => {
  const { problems, travelled } = jitterProblems(steadyWalk(40), 40 * 50);
  assertEquals(problems, []);
  assertEquals(travelled, 39 * 0.25);
});

Deno.test("x going back more than 1 mm between two Frames is a problem", () => {
  const samples = steadyWalk(40);
  samples[20] = { ...samples[20], x: samples[19].x - 0.002 };
  const { problems } = jitterProblems(samples, 40 * 50);
  assert(problems.some((problem) => problem.startsWith("x went back")), problems.join("; "));
});

Deno.test("a Tick step beyond the factor times the median is a problem after the warm-up", () => {
  const samples = steadyWalk(40).map((sample) =>
    sample.tick >= 25 ? { ...sample, x: sample.x + 0.25 * JITTER_STEP_FACTOR } : sample
  );
  const { problems } = jitterProblems(samples, 40 * 50);
  assert(problems.some((problem) => problem.startsWith("a Tick step")), problems.join("; "));
});

Deno.test("Ticks the sampling page dropped count into the step", () => {
  // One slow Frame: the page ran 1 Tick and dropped 4 (catch-up limit) while the copy, which
  // follows the server clock, moved 5 Ticks' worth.
  const samples = steadyWalk(40).map((sample) =>
    sample.tick >= 25
      ? { ...sample, at: sample.at + 200, dropped: 4, x: sample.x + 4 * 0.25 }
      : sample
  );
  assertEquals(jitterProblems(samples, 44 * 50).problems, []);
  const uncounted = samples.map((sample) => ({ ...sample, dropped: 0 }));
  assert(jitterProblems(uncounted, 44 * 50).problems.length > 0, "the burst without the drops");
});

Deno.test("the stop after `until` is not judged; a copy that never moves is", () => {
  const walk = steadyWalk(40);
  const stopped = [...walk, { ...walk[39], at: 40 * 50, tick: 40, x: walk[39].x - 0.004 }];
  assertEquals(jitterProblems(stopped, 39 * 50).problems, []);
  const still = steadyWalk(40, 0);
  assertEquals(jitterProblems(still, 40 * 50).problems, ["the copy never moved"]);
});
