/**
 * The display refresh rate (CORE-17, REN-31; M18 contract §6): `game.platform.displayHz` comes
 * from the shortest animation-frame intervals, not from the typical one, so a Game that cannot
 * keep up with the display does not lower the display rate to its own frame rate (which would give
 * Dynamic Resolution and Adaptive Quality a budget equal to the Game's own frame time).
 *
 * Every {@link DISPLAY_RATE_SAMPLES} intervals the estimator takes the interval at
 * {@link DISPLAY_RATE_PERCENTILE_INDEX} of the sorted window (about the 10th percentile, so a few
 * early callbacks do not count) as a candidate, `round(1000 / interval)` Hz:
 *
 * - the first window, and every candidate at or above the estimate, is taken at once;
 * - a lower candidate whose period is a whole multiple (2×, 3×, ...) of the estimate's period is
 *   what a Game that overruns its vsync looks like: it is taken only after
 *   {@link DISPLAY_RATE_FALL_WINDOWS} such windows in a row (a display that really switched to a
 *   divisor rate, e.g. 120 → 60 Hz on battery);
 * - any other lower candidate is a different display (a monitor change) and is taken at once.
 *
 * Every animation frame counts (also those the Frame Rate Cap skips). The estimate is 60 until
 * the first window. No allocation per sample: the ring and the sort buffer are preallocated.
 *
 * Internal module.
 *
 * @module
 */

/** Intervals in one estimate. */
export const DISPLAY_RATE_SAMPLES = 60;
/** The sorted-window index whose interval is the candidate (≈ 10th percentile). */
export const DISPLAY_RATE_PERCENTILE_INDEX = 5;
/**
 * Windows in a row a lower candidate at a whole multiple of the display period must last before
 * the estimate falls to it (TUNED: long enough for Dynamic Resolution and Adaptive Quality to act
 * on a Game that overruns its vsync first).
 */
export const DISPLAY_RATE_FALL_WINDOWS = 10;
/** Intervals longer than this (a hidden page, a debugger pause) are ignored, ms. */
const MAX_INTERVAL_MS = 250;
/** How far a period ratio may sit from a whole number and still count as a multiple. */
const MULTIPLE_TOLERANCE = 0.1;

/** Slots of the state array. */
const PREVIOUS = 0, HZ = 1, KNOWN = 2, LOWER_WINDOWS = 3;

/** Estimates the display rate from animation-frame timestamps. */
export class DisplayRateEstimator {
  readonly #ring = new Float64Array(DISPLAY_RATE_SAMPLES);
  readonly #sorted = new Float64Array(DISPLAY_RATE_SAMPLES);
  /** Previous timestamp (NaN: none), the estimate (Hz), 1 once known, lower windows in a row. */
  readonly #values = new Float64Array([Number.NaN, 60, 0, 0]);
  #count = 0;

  /** The estimate, Hz (60 until known). */
  get hz(): number {
    return this.#values[HZ];
  }

  /** One animation frame at `now` (ms); true when a window ended (the estimate was reconsidered). */
  sample(now: number): boolean {
    const values = this.#values;
    const previous = values[PREVIOUS];
    values[PREVIOUS] = now;
    if (Number.isNaN(previous)) return false;
    const interval = now - previous;
    if (!(interval > 0) || interval > MAX_INTERVAL_MS) return false;
    this.#ring[this.#count % DISPLAY_RATE_SAMPLES] = interval;
    this.#count++;
    if (this.#count % DISPLAY_RATE_SAMPLES !== 0) return false;
    const sorted = this.#sorted;
    sorted.set(this.#ring);
    sorted.sort();
    this.#consider(Math.round(1000 / sorted[DISPLAY_RATE_PERCENTILE_INDEX]));
    return true;
  }

  /** Forgets the previous timestamp (the page was hidden; the next interval is not a frame's). */
  reset(): void {
    this.#values[PREVIOUS] = Number.NaN;
  }

  /** Takes, holds back or rejects one window's candidate (see the module doc). */
  #consider(candidate: number): void {
    const values = this.#values;
    const current = values[HZ];
    if (values[KNOWN] === 0 || candidate >= current) {
      values[KNOWN] = 1;
      values[HZ] = candidate;
      values[LOWER_WINDOWS] = 0;
      return;
    }
    const ratio = current / candidate;
    const multiple = Math.round(ratio);
    if (multiple < 2 || Math.abs(ratio - multiple) > MULTIPLE_TOLERANCE * multiple) {
      values[HZ] = candidate; // another display
      values[LOWER_WINDOWS] = 0;
      return;
    }
    values[LOWER_WINDOWS]++;
    if (values[LOWER_WINDOWS] >= DISPLAY_RATE_FALL_WINDOWS) {
      values[HZ] = candidate;
      values[LOWER_WINDOWS] = 0;
    }
  }
}
