/**
 * The Luminance Guard's logic (A11Y-09; M18 contract §13.7, ADR 0123), pure: fed the mean OKLab
 * lightness of each measured Frame before the guard (input) and after it (output), it counts
 * luminance onsets — the mean rising by at least {@link LUMINANCE_ONSET_RISE} within
 * {@link LUMINANCE_ONSET_WINDOW_MS} — and decides the guard uniforms the post graph applies:
 *
 * - While {@link FLASH_LIMIT_PER_SECOND} output onsets lie in the last second, the next onset would
 *   be the 4th: the guard engages at once (weight 1; it also ramps up in {@link GUARD_RAMP_UP_MS}
 *   should it have been released part-way) and the graph pulls every
 *   pixel's lightness down to at most `ceiling` = the mean before the last onset +
 *   {@link GUARD_MARGIN_L}, so a further brightness burst cannot raise the mean by an onset.
 * - When the window clears, the weight ramps down slowly ({@link GUARD_RAMP_DOWN_MS}), so the
 *   release is not an onset either.
 *
 * Statistics go straight into the Renderer's `flashStats` (`guardOnsets`, `guardDamped`,
 * `outputOnsetsMaxPerSecond`). Every input travels in {@link GuardInput} (no fractional call
 * arguments, PERF-05); nothing allocates per Frame (I2).
 *
 * @module
 */

import { FLASH_LIMIT_PER_SECOND, type FlashStats } from "../../flash.ts";
import { FLASH_WINDOW_MS } from "./flash_limiter.ts";

/** The smallest rise of the mean OKLab L that counts as an onset. */
export const LUMINANCE_ONSET_RISE = 0.15;
/** The rise must happen within this time (ms). */
export const LUMINANCE_ONSET_WINDOW_MS = 250;
/** After an onset, the mean must fall this far below its peak before the next onset can count. */
export const LUMINANCE_REARM_DROP = LUMINANCE_ONSET_RISE / 2;
/** The guard's lightness ceiling sits this far above the mean before the last onset (TUNED). */
export const GUARD_MARGIN_L = 0.1;
/** Time for the guard weight to ramp from 0 to 1 (ms, TUNED). */
export const GUARD_RAMP_UP_MS = 50;
/** Time for the guard weight to ramp from 1 to 0 (ms, TUNED). */
export const GUARD_RAMP_DOWN_MS = 250;
/** Measured samples kept for the onset window (enough for 250 ms at 240 fps). */
const HISTORY = 64;

/** The guard's per-call input, refilled by the caller (one reused object). */
export interface GuardInput {
  /** Real time of the Frame or of the measured Frame (ms). */
  nowMs: number;
  /** Mean OKLab L of the measured Frame before the guard. */
  inputL: number;
  /** Mean OKLab L of the measured Frame after the guard. */
  outputL: number;
}

/** The writable view of `renderer.flashStats` the guard updates. */
export type MutableFlashStats = { -readonly [K in keyof FlashStats]: FlashStats[K] };

/** Onsets of one lightness stream (see the module doc). */
export class OnsetDetector {
  readonly #times = new Float64Array(HISTORY);
  readonly #values = new Float64Array(HISTORY);
  #count = 0;
  #next = 0;
  #armed = true;
  #peak = 0;
  /** The lowest mean of the onset window at the last onset (the level before it). */
  baseBeforeLastOnset = 0;
  /** The last onset times (ms), a ring of FLASH_LIMIT_PER_SECOND + 1 entries. */
  readonly #onsets = new Float64Array(FLASH_LIMIT_PER_SECOND + 1).fill(-Infinity);
  #nextOnset = 0;
  /** The lowest level within the onset window, written by `#lowestWithin`. */
  #low = 0;

  /**
   * Adds the sample of `input` (its `outputL` when `output`, else its `inputL`); true when it
   * completes an onset.
   */
  push(input: Readonly<GuardInput>, output: boolean): boolean {
    const nowMs = input.nowMs;
    const value = output ? input.outputL : input.inputL;
    this.#times[this.#next] = nowMs;
    this.#values[this.#next] = value;
    this.#next = (this.#next + 1) % HISTORY;
    if (this.#count < HISTORY) this.#count++;
    if (!this.#armed) {
      if (value > this.#peak) this.#peak = value;
      if (value <= this.#peak - LUMINANCE_REARM_DROP) this.#armed = true;
      return false;
    }
    this.#lowestWithin(input);
    const low = this.#low;
    if (value - low < LUMINANCE_ONSET_RISE) return false;
    this.#armed = false;
    this.#peak = value;
    this.baseBeforeLastOnset = low;
    this.#onsets[this.#nextOnset] = nowMs;
    this.#nextOnset = (this.#nextOnset + 1) % this.#onsets.length;
    return true;
  }

  /** Onsets within the 1 s window ending at `input.nowMs`. */
  onsetsWithin(input: Readonly<GuardInput>): number {
    const nowMs = input.nowMs;
    let count = 0;
    for (let index = 0; index < this.#onsets.length; index++) {
      if (nowMs - this.#onsets[index] < FLASH_WINDOW_MS) count++;
    }
    return count;
  }

  /** Writes the lowest sample in the onset window ending at `input.nowMs` into `#low`. */
  #lowestWithin(input: Readonly<GuardInput>): void {
    const nowMs = input.nowMs;
    let low = Infinity;
    for (let index = 0; index < this.#count; index++) {
      const slot = (this.#next - 1 - index + HISTORY) % HISTORY;
      if (nowMs - this.#times[slot] > LUMINANCE_ONSET_WINDOW_MS) break;
      const value = this.#values[slot];
      if (value < low) low = value;
    }
    this.#low = low; // a field, not a return value: no boxed double (PERF-05)
  }
}

/** The Luminance Guard of one backend (see the module doc). */
export class LuminanceGuard {
  /** Guard weight 0..1 (uniform `guardWeight`). */
  weight = 0;
  /** Lightness ceiling (uniform `guardCeiling`); 1 = no limit. */
  ceiling = 1;
  readonly #input = new OnsetDetector();
  readonly #output = new OnsetDetector();
  readonly #stats: MutableFlashStats;
  #lastFrameMs = NaN;
  #engaged = false;

  constructor(stats: MutableFlashStats) {
    this.#stats = stats;
  }

  /** True while the next output onset would be beyond the limit (the guard is engaged). */
  get engaged(): boolean {
    return this.#engaged;
  }

  /** A measured Frame arrived (`nowMs` is the time the Frame was drawn). */
  measure(input: Readonly<GuardInput>): void {
    const inputOnset = this.#input.push(input, false);
    const outputOnset = this.#output.push(input, true);
    const stats = this.#stats;
    if (inputOnset) {
      stats.guardOnsets++;
      if (!outputOnset) stats.guardDamped++;
    }
    const perSecond = this.#output.onsetsWithin(input);
    if (perSecond > stats.outputOnsetsMaxPerSecond) stats.outputOnsetsMaxPerSecond = perSecond;
    const engaged = perSecond >= FLASH_LIMIT_PER_SECOND;
    if (engaged && !this.#engaged) {
      // Engage at once: the next onset may follow within the probe's latency.
      this.ceiling = Math.min(1, this.#output.baseBeforeLastOnset + GUARD_MARGIN_L);
      this.weight = 1;
    }
    this.#engaged = engaged;
  }

  /** Each drawn Frame: ramps the weight toward engaged (1) or released (0). */
  frame(input: Readonly<GuardInput>): void {
    const nowMs = input.nowMs;
    const last = this.#lastFrameMs;
    this.#lastFrameMs = nowMs;
    if (!(last === last)) return;
    const dt = nowMs - last;
    if (!(dt > 0)) return;
    if (this.#engaged) {
      this.weight = Math.min(1, this.weight + dt / GUARD_RAMP_UP_MS);
    } else if (this.weight > 0) {
      this.weight = Math.max(0, this.weight - dt / GUARD_RAMP_DOWN_MS);
      if (this.weight === 0) this.ceiling = 1;
    }
  }
}
