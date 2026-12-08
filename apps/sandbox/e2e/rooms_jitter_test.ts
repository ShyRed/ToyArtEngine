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

Deno.test("a step back right after an Owner stall, within the extrapolation, is explained", () => {
  // The Owner's page stalls for 250 ms after Tick 19 (dropping 4 Ticks; its Frame after the stall
  // is at 1250 ms); the copy, extrapolated past the Owner's newest state meanwhile, is corrected
  // 0.2 m back once the late states arrive, at Tick 28 (1400 ms).
  const owner = steadyWalk(40).map((sample) =>
    sample.tick >= 20 ? { ...sample, at: sample.at + 250, dropped: 4, x: sample.x - 1 } : sample
  );
  const samples = steadyWalk(40);
  samples[28] = { ...samples[28], x: samples[27].x - 0.2 };
  const { problems, explained } = jitterProblems(samples, 40 * 50, owner);
  assertEquals(problems, []);
  assertEquals(explained.length, 1);
  assert(explained[0].startsWith("x went back 0.2000 m at tick 28"), explained[0]);
});

Deno.test("a step back without an Owner stall, or beyond the extrapolation, stays a problem", () => {
  const samples = steadyWalk(40);
  samples[24] = { ...samples[24], x: samples[23].x - 0.2 };
  const smoothOwner = steadyWalk(40);
  const smooth = jitterProblems(samples, 40 * 50, smoothOwner);
  assert(smooth.problems.some((problem) => problem.startsWith("x went back")), "no stall");
  assertEquals(smooth.explained, []);
  // 0.25 m per Tick over 5 Ticks of extrapolation: at most 1.25 m back.
  const stalled = smoothOwner.map((sample) =>
    sample.tick >= 20 ? { ...sample, at: sample.at + 250 } : sample
  );
  samples[28] = { ...samples[28], x: samples[27].x - 1.5 };
  const far = jitterProblems(samples, 40 * 50, stalled);
  assert(far.problems.some((problem) => problem.startsWith("x went back 1.5000")), "too far");
});
