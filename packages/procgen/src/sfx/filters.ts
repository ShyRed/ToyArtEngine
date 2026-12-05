/**
 * TPT state-variable filters of the SFX synth (M14 contract §9.2): the trapezoidal
 * (topology-preserving) SVF with low-pass, high-pass and unity-peak band-pass outputs, and a cutoff
 * that may sweep exponentially.
 *
 * @module
 */

import { SFX_MIN_HZ, SFX_NYQUIST_FRACTION } from "./sfx_constants.ts";

/** Which output of the SVF a filter uses. */
export type SvfType = "lowpass" | "highpass" | "bandpass";

/** One TPT state-variable filter; `setCutoff` may be called every sample. */
export class StateVariableFilter {
  #ic1 = 0;
  #ic2 = 0;
  #a1 = 0;
  #a2 = 0;
  #a3 = 0;
  readonly #k: number;
  readonly #type: SvfType;
  readonly #sampleRate: number;

  /** A filter of `type` with quality `q` at `cutoffHz`. */
  constructor(type: SvfType, cutoffHz: number, q: number, sampleRate: number) {
    this.#type = type;
    this.#k = 1 / q;
    this.#sampleRate = sampleRate;
    this.setCutoff(cutoffHz);
  }

  /** Moves the cutoff, clamped to 20 Hz..0.45 × the sample rate; the state is kept. */
  setCutoff(cutoffHz: number): void {
    const highest = this.#sampleRate * SFX_NYQUIST_FRACTION;
    const hz = cutoffHz < SFX_MIN_HZ ? SFX_MIN_HZ : cutoffHz > highest ? highest : cutoffHz;
    const g = Math.tan(Math.PI * hz / this.#sampleRate);
    this.#a1 = 1 / (1 + g * (g + this.#k));
    this.#a2 = g * this.#a1;
    this.#a3 = g * this.#a2;
  }

  /** Filters one sample. */
  process(input: number): number {
    const v3 = input - this.#ic2;
    const v1 = this.#a1 * this.#ic1 + this.#a2 * v3;
    const v2 = this.#ic2 + this.#a2 * this.#ic1 + this.#a3 * v3;
    this.#ic1 = 2 * v1 - this.#ic1;
    this.#ic2 = 2 * v2 - this.#ic2;
    switch (this.#type) {
      case "lowpass":
        return v2;
      case "highpass":
        return input - this.#k * v1 - v2;
      case "bandpass":
        return this.#k * v1;
    }
  }
}

/** The cutoff of a sweep from `fromHz` to `toHz` at progress `p` (0..1), exponential in Hz. */
export function sweepHz(fromHz: number, toHz: number, p: number): number {
  return fromHz * Math.pow(toHz / fromHz, p);
}
