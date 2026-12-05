/**
 * Pitch over one note (M14 contract §9.2): a two- or three-point slide across the note's length
 * and a vibrato whose rate moves linearly to `vibratoEndRatio` × its start.
 *
 * @module
 */

import { SinePhase } from "./oscillators.ts";

/** A layer's pitch with its range sampled and every scale applied. */
export interface ResolvedPitch {
  readonly startHz: number;
  /** Ratio of the start; 1 = no slide. */
  readonly slideTo: number;
  /** Middle point ratio of a three-point slide, or undefined. */
  readonly slideVia: number | undefined;
  readonly slide: "linear" | "exponential";
  readonly vibratoHz: number;
  readonly vibratoDepth: number;
  readonly vibratoEndRatio: number;
}

/** The slide ratio (relative to the start) at progress `p` (0..1) of the note. */
export function slideRatio(pitch: ResolvedPitch, p: number): number {
  if (pitch.slideVia === undefined) return interpolate(pitch, 1, pitch.slideTo, p);
  if (p < 0.5) return interpolate(pitch, 1, pitch.slideVia, p * 2);
  return interpolate(pitch, pitch.slideVia, pitch.slideTo, p * 2 - 1);
}

function interpolate(pitch: ResolvedPitch, from: number, to: number, p: number): number {
  if (from === to) return from;
  return pitch.slide === "linear" ? from + (to - from) * p : from * Math.pow(to / from, p);
}

/** The frequency of one note sample by sample; one instance per note (keeps the vibrato phase). */
export class PitchCurve {
  readonly #vibrato = new SinePhase();
  readonly #pitch: ResolvedPitch;
  readonly #noteSeconds: number;
  readonly #sampleRate: number;
  readonly #scale: number;

  /** A note of `noteSeconds` at `scale` × the pitch (arpeggio steps and grain pitch). */
  constructor(pitch: ResolvedPitch, scale: number, noteSeconds: number, sampleRate: number) {
    this.#pitch = pitch;
    this.#scale = scale;
    this.#noteSeconds = noteSeconds;
    this.#sampleRate = sampleRate;
  }

  /** The frequency at `t` seconds into the note, Hz; call once per sample in order. */
  next(t: number): number {
    const pitch = this.#pitch;
    const p = this.#noteSeconds > 0 ? Math.min(1, t / this.#noteSeconds) : 0;
    let hz = pitch.startHz * this.#scale * slideRatio(pitch, p);
    if (pitch.vibratoDepth > 0 && pitch.vibratoHz > 0) {
      const rate = pitch.vibratoHz * (1 + (pitch.vibratoEndRatio - 1) * p);
      hz *= 1 + pitch.vibratoDepth * this.#vibrato.next(rate / this.#sampleRate);
    }
    return hz;
  }
}
