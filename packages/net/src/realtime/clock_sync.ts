/**
 * The client's estimate of the server clock (M09 contract §7.4, NET-14). Every Pong is one sample:
 * `rtt = now − sentAt` and `offset = serverTimeMs − (wallAtSend + rtt / 2)`. The round-trip time
 * and its jitter are smoothed (EWMA α = 1/8 and 1/4); the offset is the median of the offsets of the
 * three lowest-RTT samples among the last eight, which ignores samples delayed by a busy network.
 *
 * `serverNow()` never decreases: once it has returned a value, an offset that drops is applied as a
 * slew of at most `CLOCK_SLEW_RATE` of the elapsed time (TUNED), and a wall clock that steps back
 * is held. Its first value takes the offset at once.
 *
 * Internal module.
 *
 * @module
 */

import type { ClockSync } from "./realtime_types.ts";

/** Samples the offset is estimated from. */
export const CLOCK_SAMPLE_WINDOW = 8;
/** Lowest-RTT samples whose offsets give the median. */
export const CLOCK_BEST_SAMPLES = 3;
/** Largest backwards slew of the offset, as a share of the elapsed time (TUNED 10 %). */
export const CLOCK_SLEW_RATE = 0.1;

const RTT_ALPHA = 1 / 8;
const JITTER_ALPHA = 1 / 4;

/** The clocks the estimate reads. */
export interface ClockSources {
  /** Monotonic ms (elapsed time for the slew). */
  now(): number;
  /** Unix ms. */
  wallClock(): number;
}

/** The ClockSync of a realtime client, plus the methods the client feeds it with. */
export class ClockEstimator implements ClockSync {
  #rttMs = Number.NaN;
  #jitterMs = 0;
  #offsetMs = 0;
  #samples = 0;
  /** Ring of the last samples: [rtt, offset] pairs. */
  readonly #ring = new Float64Array(CLOCK_SAMPLE_WINDOW * 2);
  #ringCount = 0;
  #ringNext = 0;
  /** The offset serverNow() applies (moves to `#offsetMs`, slowly when it drops). */
  #appliedOffsetMs = 0;
  #lastServerNow = Number.NEGATIVE_INFINITY;
  #lastCallAt = Number.NaN;
  readonly #sources: ClockSources;

  constructor(sources: ClockSources) {
    this.#sources = sources;
  }

  /** Smoothed round-trip time, ms; NaN before the first Pong. */
  get rttMs(): number {
    return this.#rttMs;
  }

  /** Smoothed |rtt − srtt|, ms. */
  get jitterMs(): number {
    return this.#jitterMs;
  }

  /** serverTime − localTime estimate, ms. */
  get offsetMs(): number {
    return this.#offsetMs;
  }

  /** Number of Pong samples so far. */
  get samples(): number {
    return this.#samples;
  }

  /** Estimated server Unix ms now; never smaller than a value it returned before. */
  serverNow(): number {
    const now = this.#sources.now();
    const elapsed = Number.isNaN(this.#lastCallAt) ? 0 : Math.max(0, now - this.#lastCallAt);
    this.#lastCallAt = now;
    // The first value takes the offset at once: there is no earlier value to stay above.
    if (
      this.#lastServerNow === Number.NEGATIVE_INFINITY || this.#offsetMs >= this.#appliedOffsetMs
    ) {
      this.#appliedOffsetMs = this.#offsetMs;
    } else {
      this.#appliedOffsetMs = Math.max(
        this.#offsetMs,
        this.#appliedOffsetMs - CLOCK_SLEW_RATE * elapsed,
      );
    }
    const value = Math.max(this.#lastServerNow, this.#sources.wallClock() + this.#appliedOffsetMs);
    this.#lastServerNow = value;
    return value;
  }

  /**
   * A first offset from the Welcome (`serverTimeMs` against the Hello's send time). It sets the
   * offset only while there is no Pong sample and does not count as a sample.
   */
  seed(serverTimeMs: number, wallAtSend: number, rttMs: number): void {
    if (this.#samples > 0) return;
    this.#offsetMs = serverTimeMs - (wallAtSend + rttMs / 2);
  }

  /** Adds one Pong sample. */
  addSample(rttMs: number, serverTimeMs: number, wallAtSend: number): void {
    const rtt = Math.max(0, rttMs);
    const offset = serverTimeMs - (wallAtSend + rtt / 2);
    if (this.#samples === 0) {
      this.#rttMs = rtt;
      this.#jitterMs = 0;
    } else {
      this.#jitterMs += (Math.abs(rtt - this.#rttMs) - this.#jitterMs) * JITTER_ALPHA;
      this.#rttMs += (rtt - this.#rttMs) * RTT_ALPHA;
    }
    this.#samples += 1;
    this.#ring[this.#ringNext * 2] = rtt;
    this.#ring[this.#ringNext * 2 + 1] = offset;
    this.#ringNext = (this.#ringNext + 1) % CLOCK_SAMPLE_WINDOW;
    this.#ringCount = Math.min(this.#ringCount + 1, CLOCK_SAMPLE_WINDOW);
    this.#offsetMs = this.#bestOffset();
  }

  /** Median offset of the lowest-RTT samples in the ring. */
  #bestOffset(): number {
    const pairs: [number, number][] = [];
    for (let i = 0; i < this.#ringCount; i++) {
      pairs.push([this.#ring[i * 2], this.#ring[i * 2 + 1]]);
    }
    pairs.sort((a, b) => a[0] - b[0]);
    const offsets = pairs.slice(0, CLOCK_BEST_SAMPLES).map((pair) => pair[1]).sort((a, b) => a - b);
    const middle = Math.floor(offsets.length / 2);
    return offsets.length % 2 === 1 ? offsets[middle] : (offsets[middle - 1] + offsets[middle]) / 2;
  }
}
