/**
 * The smoothness rules of the M09 `--clients 2` exit criterion (contract §15.1), judged on the
 * samples `rooms.e2e.ts` takes of a Remote Copy every Frame. Pure functions, so the rules have a
 * unit test (`rooms_jitter_test.ts`) apart from the browser run.
 *
 * @module
 */

/**
 * One Frame's sample of a Remote Copy: wall clock (shared by every page), Tick, the Ticks the page
 * dropped so far (catch-up limit) and x.
 */
export interface CopySample {
  readonly at: number;
  readonly tick: number;
  readonly dropped: number;
  readonly x: number;
}

/** TUNED (§15.1): motion before this much time after it started is not judged for jitter. */
export const JITTER_WARMUP_MS = 300;
/** TUNED (§15.1): no Tick step may exceed this multiple of the median step. */
export const JITTER_STEP_FACTOR = 3;

/**
 * §15.1's smoothness rules on samples of a copy walking +x, judged while the Owner walks (up to
 * `until`, wall clock: the key release plus the interpolation delay, so the stop is not judged):
 * x never decreases by more than 1 mm between two Frames, and after the first
 * {@link JITTER_WARMUP_MS} of motion no per-Tick step exceeds {@link JITTER_STEP_FACTOR} × the
 * median step. A Tick step counts the Ticks the sampling page dropped too (an overloaded page runs
 * fewer Ticks than its clock while the copy follows the server clock). Returns the problems (empty
 * when smooth) and the whole distance travelled.
 */
export function jitterProblems(
  samples: readonly CopySample[],
  until: number,
): { readonly problems: string[]; readonly travelled: number } {
  const problems: string[] = [];
  if (samples.length < 2) return { problems: ["fewer than 2 samples"], travelled: 0 };
  for (let i = 1; i < samples.length && samples[i].at <= until; i++) {
    const back = samples[i - 1].x - samples[i].x;
    if (back > 0.001) {
      problems.push(`x went back ${back.toFixed(4)} m at tick ${samples[i].tick}`);
    }
  }
  const start = samples.find((sample) => sample.x > samples[0].x + 0.001);
  if (start === undefined) return { problems: [...problems, "the copy never moved"], travelled: 0 };
  const judged = samples.filter((sample) =>
    sample.at >= start.at + JITTER_WARMUP_MS && sample.at <= until
  );
  const steps: number[] = [];
  for (let i = 1; i < judged.length; i++) {
    const ticks = judged[i].tick - judged[i - 1].tick + judged[i].dropped - judged[i - 1].dropped;
    if (ticks > 0) steps.push((judged[i].x - judged[i - 1].x) / ticks);
  }
  if (steps.length < 10) {
    problems.push(`only ${steps.length} Tick steps to judge`);
  } else {
    const sorted = [...steps].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const largest = sorted[sorted.length - 1];
    if (largest > JITTER_STEP_FACTOR * median) {
      problems.push(
        `a Tick step of ${largest.toFixed(4)} m exceeds ${JITTER_STEP_FACTOR} × the median ${
          median.toFixed(4)
        } m`,
      );
    }
  }
  return { problems, travelled: samples[samples.length - 1].x - samples[0].x };
}
