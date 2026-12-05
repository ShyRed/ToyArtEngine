/**
 * Phase-accumulator oscillators of the SFX synth (M14 contract §9.2): sine, triangle and the
 * PolyBLEP band-limited square and saw. Float64 throughout; pure apart from the phase each
 * oscillator keeps.
 *
 * @module
 */

const TWO_PI = 2 * Math.PI;

/** The pitched waveforms an {@link Oscillator} draws. */
export type OscillatorShape = "sine" | "triangle" | "square" | "saw";

/**
 * The PolyBLEP correction at phase `t` (0..1) for a phase step `dt`: subtracted at a rising edge
 * of a naive saw (added at a falling one), it removes most of the aliasing of the jump.
 */
export function polyBlep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

/** One oscillator with its own phase (0..1). Every shape starts at phase 0. */
export class Oscillator {
  #phase = 0;
  readonly #shape: OscillatorShape;
  readonly #duty: number;
  readonly #sampleRate: number;

  /** `duty` is the square's high fraction (0.05..0.95); other shapes ignore it. */
  constructor(shape: OscillatorShape, sampleRate: number, duty = 0.5) {
    this.#shape = shape;
    this.#sampleRate = sampleRate;
    this.#duty = duty;
  }

  /** The next sample (−1..1, PolyBLEP shapes may overshoot slightly) at `frequencyHz`. */
  next(frequencyHz: number): number {
    const dt = frequencyHz / this.#sampleRate;
    const t = this.#phase;
    let value: number;
    switch (this.#shape) {
      case "sine":
        value = Math.sin(TWO_PI * t);
        break;
      case "triangle": {
        // Starts at 0 rising, like the sine.
        const shifted = t + 0.25 < 1 ? t + 0.25 : t - 0.75;
        value = 1 - 4 * Math.abs(shifted - 0.5);
        break;
      }
      case "saw":
        value = 2 * t - 1 - polyBlep(t, dt);
        break;
      case "square": {
        const duty = this.#duty;
        value = t < duty ? 1 : -1;
        value += polyBlep(t, dt);
        const fall = t - duty < 0 ? t - duty + 1 : t - duty;
        value -= polyBlep(fall, dt);
        break;
      }
    }
    let phase = t + dt;
    while (phase >= 1) phase -= 1;
    this.#phase = phase;
    return value;
  }
}

/** A plain sine phase accumulator (modal modes, FM operators, vibrato and wobble). */
export class SinePhase {
  #phase = 0;

  /** sin(2π·phase), then advances the phase by `step` cycles. */
  next(step: number): number {
    const value = Math.sin(TWO_PI * this.#phase);
    let phase = this.#phase + step;
    while (phase >= 1) phase -= 1;
    this.#phase = phase;
    return value;
  }

  /** The current phase in cycles (0..1). */
  get phase(): number {
    return this.#phase;
  }
}
