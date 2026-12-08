/**
 * The smoothness rules of the M09 `--clients 2` exit criterion (contract §15.1), judged on the
 * samples `rooms.e2e.ts` takes of a Remote Copy every Frame. Pure functions, so the rules have a
 * unit test (`rooms_jitter_test.ts`) apart from the browser run.
 *
 * @module
 */

import {
  DEFAULT_EXTRAPOLATION_LIMIT_MS,
  DEFAULT_INTERPOLATION_DELAY_MS,
} from "../../../packages/net/src/replication/replication_types.ts";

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
/** A Tick at 20 Hz, ms. */
const TICK_MS = 50;
/**
 * TUNED: how long after the end of an Owner stall a Remote Copy may still step back: the
 * interpolation delay, the stalled updates' trip to the sampling page and a slow Frame there.
 */
export const OWNER_STALL_WINDOW_MS = 1000;

/**
 * The Owner's own samples of the walking Entity, on the same wall clock (the Owner's page).
 * Optional: without them every step back is a problem.
 */
export type OwnerSamples = readonly CopySample[];

/**
 * §15.1's smoothness rules on samples of a copy walking +x, judged while the Owner walks (up to
 * `until`, wall clock: the key release plus the interpolation delay, so the stop is not judged):
 * x never decreases by more than 1 mm between two Frames, and after the first
 * {@link JITTER_WARMUP_MS} of motion no per-Tick step exceeds {@link JITTER_STEP_FACTOR} × the
 * median step. A Tick step counts the Ticks the sampling page dropped too (an overloaded page runs
 * fewer Ticks than its clock while the copy follows the server clock).
 *
 * One exception, from the M09 contract's own rule (past the newest state a copy extrapolates by
 * velocity for up to 250 ms): when the Owner's page stalled for longer than the interpolation
 * delay, the copy runs ahead of the Owner's real, stalled path and is then corrected back onto it.
 * A step back within {@link OWNER_STALL_WINDOW_MS} after such a stall in `owner`'s samples, and no
 * larger than the Owner's largest per-Tick step over the extrapolation limit, is returned in
 * `explained` instead of `problems`. Returns the problems (empty when smooth), the explained steps
 * and the whole distance travelled.
 */
export function jitterProblems(
  samples: readonly CopySample[],
  until: number,
  owner: OwnerSamples = [],
): { readonly problems: string[]; readonly explained: string[]; readonly travelled: number } {
  const problems: string[] = [];
  const explained: string[] = [];
  if (samples.length < 2) {
    return { problems: ["fewer than 2 samples"], explained, travelled: 0 };
  }
  const stalls = ownerStallEnds(owner);
  const overshoot = largestTickStep(owner) * (DEFAULT_EXTRAPOLATION_LIMIT_MS / TICK_MS);
  for (let i = 1; i < samples.length && samples[i].at <= until; i++) {
    const back = samples[i - 1].x - samples[i].x;
    if (back <= 0.001) continue;
    const text = `x went back ${back.toFixed(4)} m at tick ${samples[i].tick}`;
    const at = samples[i].at;
    const afterStall = stalls.some((end) => end <= at && at - end <= OWNER_STALL_WINDOW_MS);
    if (afterStall && back <= overshoot) {
      explained.push(`${text}, after an Owner stall (extrapolation ≤ ${overshoot.toFixed(3)} m)`);
    } else {
      problems.push(text);
    }
  }
  const start = samples.find((sample) => sample.x > samples[0].x + 0.001);
  if (start === undefined) {
    return { problems: [...problems, "the copy never moved"], explained, travelled: 0 };
  }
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
  return { problems, explained, travelled: samples[samples.length - 1].x - samples[0].x };
}

/** Wall-clock ends of the Owner's Frame gaps longer than the interpolation delay. */
function ownerStallEnds(owner: OwnerSamples): number[] {
  const ends: number[] = [];
  for (let i = 1; i < owner.length; i++) {
    if (owner[i].at - owner[i - 1].at > DEFAULT_INTERPOLATION_DELAY_MS) ends.push(owner[i].at);
  }
  return ends;
}

/** The Owner's largest step per Tick (its own simulation, dropped Ticks counted), m. */
function largestTickStep(owner: OwnerSamples): number {
  let largest = 0;
  for (let i = 1; i < owner.length; i++) {
    const ticks = owner[i].tick - owner[i - 1].tick + owner[i].dropped - owner[i - 1].dropped;
    if (ticks > 0) largest = Math.max(largest, (owner[i].x - owner[i - 1].x) / ticks);
  }
  return largest;
}
