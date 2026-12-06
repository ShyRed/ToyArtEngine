/**
 * The four stems of the sandbox music box (M15 §12.1): `toy-band-base` (bass), `toy-band-rhythm`
 * (felt drums), `toy-band-melody` (music box) and `toy-band-sparkle` (glockenspiel), each 2 bars at
 * 120 BPM, mono, 16 kHz, rendered note by note from the shipped `TOY_INSTRUMENTS` with `renderSfx`
 * at the note's exact pitch. Notes that ring past the loop end wrap around onto its start, so each
 * stem loops without a seam. The layers match `score.toy-band-stems` (`toy_band_stems.ts`).
 *
 * @module
 */

import type { ToyInstrument } from "@toyart/procgen";
import { gmDrumPiece, TOY_INSTRUMENTS } from "@toyart/procgen/music";
import { renderSfx } from "@toyart/procgen/sfx";
import {
  TOY_BAND_STEMS_BARS,
  TOY_BAND_STEMS_BEATS_PER_BAR,
  TOY_BAND_STEMS_BPM,
  type ToyBandLayer,
} from "../../../apps/sandbox/src/levels/toy_band_stems.ts";
import { normalizePeak } from "./wav_encode.ts";

/** Sample rate of the stems, Hz (§12.1: 4 s of 16-bit mono stays under 160 KB). */
export const STEM_SAMPLE_RATE = 16_000;
/** Default release fade of a held note, ms (M15 §6.1). */
const DEFAULT_RELEASE_MS = 80;

/** One note of a stem: start and length in beats, MIDI note (drums: GM key), velocity 0..1. */
export interface StemNote {
  readonly beat: number;
  readonly length: number;
  readonly note: number;
  readonly velocity: number;
}

/** One stem: its Toy Instrument, notes and written peak. */
export interface StemSpec {
  readonly layer: ToyBandLayer;
  readonly instrument: string;
  /** Peak of the written stem (the four peaks set the mix between the layers). */
  readonly peak: number;
  readonly notes: readonly StemNote[];
}

/** `count` notes `step` beats apart from `start`. */
function every(start: number, step: number, count: number, note: number, velocity: number) {
  return Array.from({ length: count }, (_, i) => ({
    beat: start + i * step,
    length: step,
    note,
    velocity,
  }));
}

/** Notes from [beat, length, note] rows at one velocity. */
function rows(velocity: number, list: readonly (readonly [number, number, number])[]): StemNote[] {
  return list.map(([beat, length, note]) => ({ beat, length, note, velocity }));
}

/** The four stems, in layer order: an original C major phrase over C, G, F, G. */
export const STEM_SPECS: readonly StemSpec[] = [
  {
    layer: "base",
    instrument: "bass",
    peak: 0.6,
    notes: rows(0.85, [
      [0, 1.5, 48],
      [1.5, 0.5, 48],
      [2, 1, 43],
      [3, 1, 45],
      [4, 1.5, 41],
      [5.5, 0.5, 41],
      [6, 1, 43],
      [7, 1, 47],
    ]),
  },
  {
    layer: "rhythm",
    instrument: "feltDrums",
    peak: 0.6,
    notes: [
      ...rows(0.9, [[0, 1, 36], [2, 1, 36], [4, 1, 36], [6, 0.5, 36], [6.5, 0.5, 36]]),
      ...rows(0.75, [[1, 1, 38], [3, 1, 38], [5, 1, 38], [7, 1, 38]]),
      ...every(0, 0.5, 16, 42, 0.45),
    ].sort((a, b) => a.beat - b.beat),
  },
  {
    layer: "melody",
    instrument: "musicBox",
    peak: 0.5,
    notes: rows(0.8, [
      [0, 0.5, 84],
      [0.5, 0.5, 88],
      [1, 1, 91],
      [2, 0.5, 88],
      [2.5, 0.5, 86],
      [3, 0.5, 84],
      [3.5, 0.5, 79],
      [4, 0.5, 77],
      [4.5, 0.5, 81],
      [5, 1, 84],
      [6, 0.5, 83],
      [6.5, 0.5, 79],
      [7, 1, 74],
    ]),
  },
  {
    layer: "sparkle",
    instrument: "glockenspiel",
    peak: 0.35,
    notes: rows(0.6, [
      [0.5, 0.5, 91],
      [1.5, 0.5, 96],
      [2.5, 0.5, 91],
      [3.5, 0.5, 88],
      [4.5, 0.5, 89],
      [5.5, 0.5, 93],
      [6.5, 0.5, 91],
      [7.5, 0.5, 86],
    ]),
  },
];

/** Samples per beat at 120 BPM and 16 kHz (8000). */
const SAMPLES_PER_BEAT = 60 / TOY_BAND_STEMS_BPM * STEM_SAMPLE_RATE;

/** Length of every stem in samples: whole bars (64 000, 4 s). */
export function stemLength(): number {
  return Math.round(TOY_BAND_STEMS_BARS * TOY_BAND_STEMS_BEATS_PER_BAR * SAMPLES_PER_BEAT);
}

/** One note's samples through its instrument: the drum piece, or the preset at the note's pitch. */
function renderNote(instrument: ToyInstrument, note: StemNote, seed: number): Float32Array {
  const gainDb = (instrument.gainDb ?? 0) + 20 * Math.log10(note.velocity);
  if (instrument.kind === "drums") {
    const preset = instrument.pieces[gmDrumPiece(note.note)];
    return renderSfx(preset, { seed, sampleRate: STEM_SAMPLE_RATE, variation: { gainDb } });
  }
  const pitchScale = 2 ** ((note.note - instrument.baseNote) / 12);
  const samples = renderSfx(instrument.preset, {
    seed,
    sampleRate: STEM_SAMPLE_RATE,
    variation: { pitchScale, gainDb },
  });
  if (instrument.sustain) releaseAt(samples, note, instrument.releaseMs ?? DEFAULT_RELEASE_MS);
  return samples;
}

/** A held note ends at its length with a linear release fade (M15 §6.1). */
function releaseAt(samples: Float32Array, note: StemNote, releaseMs: number): void {
  const end = Math.round(note.length * SAMPLES_PER_BEAT);
  const fade = Math.max(1, Math.round(releaseMs / 1000 * STEM_SAMPLE_RATE));
  for (let i = end; i < samples.length; i++) {
    const t = i - end;
    samples[i] = t < fade ? samples[i] * (1 - t / fade) : 0;
  }
}

/** A stem's samples: every note mixed at its beat, wrapped around the loop end, peak-normalized. */
export function renderStem(spec: StemSpec): Float32Array {
  const instrument = TOY_INSTRUMENTS[spec.instrument];
  if (instrument === undefined) throw new Error(`no Toy Instrument named ${spec.instrument}`);
  const length = stemLength();
  const mix = new Float64Array(length);
  spec.notes.forEach((note, index) => {
    const samples = renderNote(instrument, note, index + 1);
    const start = Math.round(note.beat * SAMPLES_PER_BEAT);
    for (let i = 0; i < samples.length; i++) mix[(start + i) % length] += samples[i];
  });
  return normalizePeak(Float32Array.from(mix), spec.peak);
}
