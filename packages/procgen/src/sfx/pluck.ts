/**
 * The `pluck` voice (M15 contract §6.2): a Karplus-Strong string for plucked strings and bass. A
 * delay line filled with a seeded white-noise burst feeds back through a two-point averaging loop
 * filter (exactly half a sample of delay at every frequency) and a first-order all-pass that adds
 * the fractional rest of the period, so the string sounds within a few cents of its frequency.
 *
 * @module
 */

import type { SeededRandom } from "@toyart/core";
import { whiteNoise } from "./noise.ts";

/**
 * Gain of one trip around the string loop (TUNED): just below 1, so low strings also fade a
 * little on their own; the layer's envelope does the rest.
 */
export const PLUCK_LOOP_GAIN = 0.999;

/**
 * Smallest fractional delay the all-pass adds, samples (TUNED). Keeping it above 0 keeps the
 * all-pass coefficient away from 1, where it rings and tunes poorly.
 */
const PLUCK_MIN_FRACTION = 0.1;

/** Delay of the two-point averaging loop filter, samples. */
const AVERAGE_DELAY = 0.5;

/**
 * One note of a `pluck` layer. The string is tuned to the frequency of the first sample asked for
 * (`pluck` layers reject slides and vibrato, so a note keeps one frequency) and excited then with
 * one period of white noise from the layer's noise generator, its mean removed.
 */
export class PluckVoice {
  #line: Float64Array | undefined;
  #index = 0;
  #lastOut = 0;
  #allpassIn = 0;
  #allpassOut = 0;
  #coefficient = 0;
  readonly #sampleRate: number;
  readonly #noise: SeededRandom;

  /** A string at `sampleRate` excited by draws from `noise`. */
  constructor(sampleRate: number, noise: SeededRandom) {
    this.#sampleRate = sampleRate;
    this.#noise = noise;
  }

  /** The next sample (before the envelope); the first call tunes and plucks the string. */
  next(frequencyHz: number): number {
    const line = this.#line ?? this.#pluck(frequencyHz);
    const out = line[this.#index];
    const averaged = PLUCK_LOOP_GAIN * 0.5 * (out + this.#lastOut);
    this.#lastOut = out;
    const passed = this.#coefficient * averaged + this.#allpassIn -
      this.#coefficient * this.#allpassOut;
    this.#allpassIn = averaged;
    this.#allpassOut = passed;
    line[this.#index] = passed;
    this.#index = this.#index + 1 === line.length ? 0 : this.#index + 1;
    return out;
  }

  /** Sizes the delay line and the all-pass for `frequencyHz` and fills the line with noise. */
  #pluck(frequencyHz: number): Float64Array {
    const tuning = pluckTuning(frequencyHz, this.#sampleRate);
    this.#coefficient = tuning.coefficient;
    const line = new Float64Array(tuning.length);
    let sum = 0;
    for (let i = 0; i < line.length; i++) {
      line[i] = whiteNoise(this.#noise);
      sum += line[i];
    }
    const mean = sum / line.length;
    for (let i = 0; i < line.length; i++) line[i] -= mean;
    this.#line = line;
    return line;
  }
}

/** How a string of one frequency is built: delay line length and all-pass coefficient. */
export interface PluckTuning {
  /** Whole samples of the delay line (at least 1). */
  readonly length: number;
  /** The all-pass coefficient that adds the fractional rest of the period. */
  readonly coefficient: number;
}

/**
 * The delay line length and all-pass coefficient for a string at `frequencyHz`. The loop's period
 * `sampleRate / frequencyHz` is the line, the averaging filter's half sample and the all-pass's
 * fraction `d`; the coefficient makes the all-pass's phase delay exactly `d` at the fundamental
 * (not only at low frequencies), which keeps high strings in tune.
 */
export function pluckTuning(frequencyHz: number, sampleRate: number): PluckTuning {
  const period = sampleRate / frequencyHz;
  const length = Math.max(1, Math.floor(period - AVERAGE_DELAY - PLUCK_MIN_FRACTION));
  const fraction = period - AVERAGE_DELAY - length;
  const omega = 2 * Math.PI * frequencyHz / sampleRate;
  // Phase delay of (C + z⁻¹) / (1 + C z⁻¹) at ω is 1 − (2/ω)·atan(C sin ω / (1 + C cos ω)).
  const t = Math.tan(omega * (1 - fraction) / 2);
  const coefficient = t / (Math.sin(omega) - t * Math.cos(omega));
  return { length, coefficient };
}
