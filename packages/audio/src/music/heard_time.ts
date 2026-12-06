/**
 * The heard time (AUD-07, M15 contract §4.2, ADR 0099): the audio-clock time of the sample now
 * leaving the speakers, and the `performance.now()` time at which an audio time is heard. Both
 * come from `getOutputTimestamp()` when it reports a running output, else from `currentTime`
 * minus the output latency.
 *
 * @module
 */

/** The parts of an `AudioContext` the heard time reads (an offline context has fewer). */
export interface OutputClock {
  readonly currentTime: number;
  readonly outputLatency?: number;
  readonly baseLatency?: number;
  getOutputTimestamp?(): AudioTimestamp;
}

/** Maps between the audio clock, the heard time and `performance.now()`. */
export class HeardClock {
  readonly #context: OutputClock;
  readonly #performanceNow: () => number;

  /** `performanceNow` defaults to `performance.now()` (tests pass the fake context's). */
  constructor(context: OutputClock, performanceNow: () => number = () => performance.now()) {
    this.#context = context;
    this.#performanceNow = performanceNow;
  }

  /** `performance.now()`, ms. */
  performanceNow(): number {
    return this.#performanceNow();
  }

  /**
   * The heard time, s: `contextTime + (performance.now() − performanceTime) / 1000` from a running
   * output timestamp, else `currentTime − outputLatency` (`baseLatency` when it is missing).
   */
  heardTime(): number {
    const context = this.#context;
    const timestamp = context.getOutputTimestamp?.();
    if (timestamp !== undefined && runningOutput(timestamp)) {
      return timestamp.contextTime! + (this.#performanceNow() - timestamp.performanceTime!) / 1000;
    }
    return context.currentTime - this.#latency();
  }

  /** The `performance.now()` time (ms) at which audio time `audioS` is heard. */
  performanceTimeOf(audioS: number): number {
    const context = this.#context;
    const timestamp = context.getOutputTimestamp?.();
    if (timestamp !== undefined && runningOutput(timestamp)) {
      return timestamp.performanceTime! + (audioS - timestamp.contextTime!) * 1000;
    }
    const heard = context.currentTime - this.#latency();
    return this.#performanceNow() + (audioS - heard) * 1000;
  }

  #latency(): number {
    const context = this.#context;
    const latency = context.outputLatency ?? context.baseLatency ?? 0;
    return Number.isFinite(latency) && latency > 0 ? latency : 0;
  }
}

/** True when the timestamp describes an output that runs (headless and suspended report zeros). */
function runningOutput(timestamp: AudioTimestamp): boolean {
  const performanceTime = timestamp.performanceTime;
  return timestamp.contextTime !== undefined && performanceTime !== undefined &&
    performanceTime > 0;
}
