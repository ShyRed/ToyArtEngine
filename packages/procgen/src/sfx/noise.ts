/**
 * Noise sources of the SFX synth (M14 contract §9.2): white noise from core's PRNG and pink noise
 * by Paul Kellet's refined filter over it.
 *
 * @module
 */

import type { SeededRandom } from "@toyart/core";

/** White noise, −1..1, drawn from `random` (core's xoshiro128**). */
export function whiteNoise(random: SeededRandom): number {
  return random.float() * 2 - 1;
}

/** Brings the Kellet filter's output to about the level of the white noise it filters. */
const PINK_GAIN = 0.11;

/** Pink noise (−3 dB per octave): Paul Kellet's refined seven-pole filter over white noise. */
export class PinkNoise {
  #b0 = 0;
  #b1 = 0;
  #b2 = 0;
  #b3 = 0;
  #b4 = 0;
  #b5 = 0;
  #b6 = 0;
  readonly #random: SeededRandom;

  /** Draws its white noise from `random`. */
  constructor(random: SeededRandom) {
    this.#random = random;
  }

  /** The next sample, about −1..1. */
  next(): number {
    const white = whiteNoise(this.#random);
    this.#b0 = 0.99886 * this.#b0 + white * 0.0555179;
    this.#b1 = 0.99332 * this.#b1 + white * 0.0750759;
    this.#b2 = 0.969 * this.#b2 + white * 0.153852;
    this.#b3 = 0.8665 * this.#b3 + white * 0.3104856;
    this.#b4 = 0.55 * this.#b4 + white * 0.5329522;
    this.#b5 = -0.7616 * this.#b5 - white * 0.016898;
    const pink = this.#b0 + this.#b1 + this.#b2 + this.#b3 + this.#b4 + this.#b5 + this.#b6 +
      white * 0.5362;
    this.#b6 = white * 0.115926;
    return pink * PINK_GAIN;
  }
}
