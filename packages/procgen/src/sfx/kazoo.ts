/**
 * The `kazoo` voice (M14 contract §9.2): a PolyBLEP saw through two band-pass formants at
 * `formantHz` and `2.4 × formantHz`, with a little of the dry buzz kept.
 *
 * @module
 */

import { StateVariableFilter } from "./filters.ts";
import { Oscillator } from "./oscillators.ts";
import { SFX_KAZOO_FORMANT_Q, SFX_KAZOO_SECOND_FORMANT } from "./sfx_constants.ts";

/** Level of the second formant relative to the first. */
const SECOND_FORMANT_GAIN = 0.6;
/** Level of the unfiltered saw. */
const DRY_GAIN = 0.15;

/** One note of a `kazoo` layer. */
export class KazooVoice {
  readonly #saw: Oscillator;
  readonly #first: StateVariableFilter;
  readonly #second: StateVariableFilter;

  /** Formants at `formantHz` (already scaled by `pitchScale`) and 2.4 × it. */
  constructor(formantHz: number, sampleRate: number) {
    this.#saw = new Oscillator("saw", sampleRate);
    this.#first = new StateVariableFilter("bandpass", formantHz, SFX_KAZOO_FORMANT_Q, sampleRate);
    this.#second = new StateVariableFilter(
      "bandpass",
      formantHz * SFX_KAZOO_SECOND_FORMANT,
      SFX_KAZOO_FORMANT_Q,
      sampleRate,
    );
  }

  /** The next sample (before the envelope) at `frequencyHz`. */
  next(frequencyHz: number): number {
    const buzz = this.#saw.next(frequencyHz);
    return this.#first.process(buzz) + SECOND_FORMANT_GAIN * this.#second.process(buzz) +
      DRY_GAIN * buzz;
  }
}
