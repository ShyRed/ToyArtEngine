/**
 * The `modal` voice (M14 contract §9.2): tuned resonators for wood, plastic and marimba sounds, a
 * sum of decaying sines at `modes × f`, mode `k` decaying over `decay / ratio_k`.
 *
 * @module
 */

import { envelopeAt, type EnvelopeTimes } from "./envelope.ts";
import { SinePhase } from "./oscillators.ts";
import { SFX_NYQUIST_FRACTION } from "./sfx_constants.ts";

/** One note of a `modal` layer: its own phases and per-mode envelopes. */
export class ModalVoice {
  readonly #phases: SinePhase[];
  readonly #envelopes: EnvelopeTimes[];
  readonly #weights: number[];
  readonly #ratios: readonly number[];
  readonly #sampleRate: number;

  /**
   * Modes at `ratios` (the first 1) under `envelope`; mode `k` (0-based) has weight `1 / (k + 1)`
   * and decays over `envelope.decay / ratio`.
   */
  constructor(ratios: readonly number[], envelope: EnvelopeTimes, sampleRate: number) {
    this.#ratios = ratios;
    this.#sampleRate = sampleRate;
    this.#phases = ratios.map(() => new SinePhase());
    this.#weights = ratios.map((_, k) => 1 / (k + 1));
    this.#envelopes = ratios.map((ratio) => ({ ...envelope, decay: envelope.decay / ratio }));
  }

  /** The next sample at fundamental `frequencyHz`, `t` seconds into the note (envelopes applied). */
  next(frequencyHz: number, t: number): number {
    const highest = this.#sampleRate * SFX_NYQUIST_FRACTION;
    let sum = 0;
    for (let k = 0; k < this.#ratios.length; k++) {
      const hz = frequencyHz * this.#ratios[k];
      // A mode above the usable band is silent but keeps its phase moving.
      const value = this.#phases[k].next(hz / this.#sampleRate);
      if (hz < highest) sum += value * this.#weights[k] * envelopeAt(this.#envelopes[k], t);
    }
    return sum;
  }
}
