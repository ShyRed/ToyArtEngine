/**
 * The display refresh rate (CORE-17, REN-31; M18 contract §6): `game.platform.displayHz` is
 * `1000 / median` of the last {@link DISPLAY_RATE_SAMPLES} animation-frame intervals, rounded to
 * whole Hz, 60 until that many intervals arrived. Every animation frame counts (also those the
 * Frame Rate Cap skips). No allocation per sample: the ring and the sort buffer are preallocated.
 *
 * Internal module.
 *
 * @module
 */

/** Intervals in one estimate. */
export const DISPLAY_RATE_SAMPLES = 60;
/** Intervals longer than this (a hidden page, a debugger pause) are ignored, ms. */
const MAX_INTERVAL_MS = 250;

/** Estimates the display rate from animation-frame timestamps. */
export class DisplayRateEstimator {
  readonly #ring = new Float64Array(DISPLAY_RATE_SAMPLES);
  readonly #sorted = new Float64Array(DISPLAY_RATE_SAMPLES);
  /** [0] previous timestamp (NaN: none), [1] the estimate, Hz. */
  readonly #values = new Float64Array([Number.NaN, 60]);
  #count = 0;

  /** The estimate, Hz (60 until known). */
  get hz(): number {
    return this.#values[1];
  }

  /** One animation frame at `now` (ms); true when the estimate was recomputed. */
  sample(now: number): boolean {
    const previous = this.#values[0];
    this.#values[0] = now;
    if (Number.isNaN(previous)) return false;
    const interval = now - previous;
    if (!(interval > 0) || interval > MAX_INTERVAL_MS) return false;
    this.#ring[this.#count % DISPLAY_RATE_SAMPLES] = interval;
    this.#count++;
    if (this.#count % DISPLAY_RATE_SAMPLES !== 0) return false;
    const sorted = this.#sorted;
    sorted.set(this.#ring);
    sorted.sort();
    const median = (sorted[DISPLAY_RATE_SAMPLES / 2 - 1] + sorted[DISPLAY_RATE_SAMPLES / 2]) / 2;
    this.#values[1] = Math.round(1000 / median);
    return true;
  }

  /** Forgets the previous timestamp (the page was hidden; the next interval is not a frame's). */
  reset(): void {
    this.#values[0] = Number.NaN;
  }
}
