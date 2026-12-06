/**
 * The heard time (AUD-07, M15 contract §4.2, ADR 0099): the audio-clock time of the sample now
 * leaving the speakers, and the `performance.now()` time at which an audio time is heard. Both
 * come from `getOutputTimestamp()` when it reports a running output, else from `currentTime`
 * minus the output latency.
 *
 * `getOutputTimestamp()` returns a fresh object in browsers, so the clock samples it at most every
 * {@link OUTPUT_SAMPLE_MS} and extrapolates with `performance.now()` in between: reads every Frame
 * allocate nothing. A timestamp counts only when the context runs and it is fresh when sampled: a
 * suspended context (a hidden page) keeps returning its last position with an old
 * `performanceTime`, which would run ahead of the frozen `currentTime`. The heard time is never
 * later than `currentTime`, so an extrapolation across a suspension cannot run ahead either.
 *
 * @module
 */

/** The parts of an `AudioContext` the heard time reads (an offline context has fewer). */
export interface OutputClock {
  readonly currentTime: number;
  readonly state?: AudioContextState;
  readonly outputLatency?: number;
  readonly baseLatency?: number;
  getOutputTimestamp?(): AudioTimestamp;
}

/** The output timestamp is sampled again after this long, ms (in between it is extrapolated). */
export const OUTPUT_SAMPLE_MS = 250;
/** A timestamp whose `performanceTime` is older than this when sampled is stale, ms. */
export const OUTPUT_STALE_MS = 100;

/** Maps between the audio clock, the heard time and `performance.now()`. */
export class HeardClock {
  readonly #context: OutputClock;
  readonly #performanceNow: () => number;
  /** `performance.now()` of the last sample, ms; NaN when none is cached. */
  #sampledAtMs = Number.NaN;
  /** The cached timestamp counts (a running, fresh output). */
  #valid = false;
  #contextTime = 0;
  #performanceTime = 0;
  /** `outputLatency` (else `baseLatency`) at the last sample, s. */
  #latencyS = 0;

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
   * output timestamp, else `currentTime − outputLatency` (`baseLatency` when it is missing); never
   * later than `currentTime`.
   */
  heardTime(): number {
    const nowMs = this.#performanceNow();
    const currentTime = this.#context.currentTime;
    const age = nowMs - this.#sampledAtMs;
    // Small on purpose: the per-Frame callers inline it (a call boundary would box the result).
    if (!(age >= 0 && age < OUTPUT_SAMPLE_MS)) this.#resample(nowMs);
    if (!this.#valid) return currentTime - this.#latencyS;
    const heard = this.#contextTime + (nowMs - this.#performanceTime) / 1000;
    return heard < currentTime ? heard : currentTime;
  }

  /**
   * Writes {@link heardTime} into `out.heardS`: per-Frame callers read the time from a field, as
   * a fractional return value boxes in a caller V8 does not inline.
   */
  writeHeardTime(out: { heardS: number }): void {
    out.heardS = this.heardTime();
  }

  /** The `performance.now()` time (ms) at which audio time `audioS` is heard. */
  performanceTimeOf(audioS: number): number {
    const nowMs = this.#performanceNow();
    return nowMs + (audioS - this.heardTime()) * 1000;
  }

  /**
   * Reads `getOutputTimestamp()` (a fresh object in browsers) and the latency into the cached
   * fields. The timestamp counts only while the context runs and when it is fresh.
   */
  #resample(nowMs: number): void {
    const context = this.#context;
    this.#sampledAtMs = nowMs;
    const latency = context.outputLatency ?? context.baseLatency ?? 0;
    this.#latencyS = Number.isFinite(latency) && latency > 0 ? latency : 0;
    const state = context.state;
    const running = state === undefined || state === "running";
    const timestamp = running ? context.getOutputTimestamp?.() : undefined;
    const contextTime = timestamp?.contextTime;
    const performanceTime = timestamp?.performanceTime;
    this.#valid = contextTime !== undefined && performanceTime !== undefined &&
      performanceTime > 0 && nowMs - performanceTime < OUTPUT_STALE_MS;
    if (this.#valid) {
      this.#contextTime = contextTime!;
      this.#performanceTime = performanceTime!;
    }
  }
}
