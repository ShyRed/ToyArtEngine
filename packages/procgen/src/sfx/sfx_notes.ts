/**
 * The notes one layer plays (M14 contract §9.2): a single note, the steps of an arpeggio (one
 * envelope each, optionally shuffled per variant) or grains at random times with their own pitch
 * inside the layer's span.
 *
 * @module
 */

import type { SeededRandom } from "@toyart/core";
import { SFX_GRAIN_PITCH_SEMITONES } from "./sfx_constants.ts";
import type { SfxLayer } from "./sfx_types.ts";

/** One note of a layer. */
export interface SfxNote {
  /** Start after the layer's start (its delay), ms. */
  readonly offsetMs: number;
  /** Multiplies the layer's pitch (arpeggio steps, grain pitch). */
  readonly pitchScale: number;
  /** Multiplies the envelope times (grains fit their envelope to their length). */
  readonly timeScale: number;
}

/** The single note of a layer without arpeggio or grains. */
const SINGLE_NOTE: readonly SfxNote[] = [{ offsetMs: 0, pitchScale: 1, timeScale: 1 }];

/** A frequency ratio of `semitones` semitones. */
export function semitoneRatio(semitones: number): number {
  return Math.pow(2, semitones / 12);
}

/**
 * The notes of `layer`. Draws from `random` only for a shuffled arpeggio (a Fisher-Yates shuffle
 * of the steps) and for grains (count, then per grain: length, start, pitch).
 */
export function layerNotes(layer: SfxLayer, random: SeededRandom): readonly SfxNote[] {
  if (layer.arpeggio !== undefined) {
    const semitones = [...layer.arpeggio.semitones];
    if (layer.arpeggio.shuffle === true) random.shuffle(semitones);
    const step = layer.arpeggio.stepMs;
    return semitones.map((s, i) => ({
      offsetMs: i * step,
      pitchScale: semitoneRatio(s),
      timeScale: 1,
    }));
  }
  if (layer.grains !== undefined) {
    const { count, lengthMs, spanMs } = layer.grains;
    const envelope = layer.envelope;
    const nominal = envelope.attackMs + envelope.sustainMs + envelope.decayMs;
    const grains = random.int(count[0], count[1]);
    const notes: SfxNote[] = [];
    for (let i = 0; i < grains; i++) {
      const length = random.range(lengthMs[0], lengthMs[1]);
      const offsetMs = random.range(0, spanMs - lengthMs[1]);
      const pitch = random.range(-SFX_GRAIN_PITCH_SEMITONES, SFX_GRAIN_PITCH_SEMITONES);
      notes.push({ offsetMs, pitchScale: semitoneRatio(pitch), timeScale: length / nominal });
    }
    return notes;
  }
  return SINGLE_NOTE;
}
