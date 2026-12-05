/**
 * The `fm` voice (M14 contract §9.2): bells and glass, a sine carrier phase-modulated by a sine at
 * `ratio × f` whose index decays with the envelope.
 *
 * @module
 */

import { SinePhase } from "./oscillators.ts";

const TWO_PI = 2 * Math.PI;

/** One note of an `fm` layer. */
export class FmVoice {
  #carrierPhase = 0;
  readonly #modulator = new SinePhase();
  readonly #ratio: number;
  readonly #index: number;
  readonly #sampleRate: number;

  /** Modulator at `ratio` × the carrier, modulation index `index` at full envelope. */
  constructor(ratio: number, index: number, sampleRate: number) {
    this.#ratio = ratio;
    this.#index = index;
    this.#sampleRate = sampleRate;
  }

  /** The next sample (before the envelope) at `frequencyHz`; `envelope` scales the index. */
  next(frequencyHz: number, envelope: number): number {
    const modulation = this.#modulator.next(this.#ratio * frequencyHz / this.#sampleRate);
    const value = Math.sin(TWO_PI * this.#carrierPhase + this.#index * envelope * modulation);
    let phase = this.#carrierPhase + frequencyHz / this.#sampleRate;
    while (phase >= 1) phase -= 1;
    this.#carrierPhase = phase;
    return value;
  }
}
