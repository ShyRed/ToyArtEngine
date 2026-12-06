/**
 * One note of a layer as a sample source (M14 contract §9.2): picks the voice for the layer's
 * wave and applies the envelope, so the layer renderer only asks for the next sample.
 *
 * @module
 */

import type { SeededRandom } from "@toyart/core";
import { envelopeAt, type EnvelopeTimes } from "./envelope.ts";
import { FmVoice } from "./fm.ts";
import { KazooVoice } from "./kazoo.ts";
import { ModalVoice } from "./modal.ts";
import { PinkNoise, whiteNoise } from "./noise.ts";
import { Oscillator } from "./oscillators.ts";
import { PluckVoice } from "./pluck.ts";
import type { SfxLayer } from "./sfx_types.ts";

/** A note's sample source: `next(hz, t)` is the enveloped sample `t` seconds into the note. */
export interface NoteVoice {
  next(frequencyHz: number, t: number): number;
}

/**
 * The voice of one note of `layer` under `envelope`. `formantHz` is the layer's formant with
 * `pitchScale` applied; noise voices and the `pluck` excitation draw from `noise`.
 */
export function createNoteVoice(
  layer: SfxLayer,
  envelope: EnvelopeTimes,
  formantHz: number,
  sampleRate: number,
  noise: SeededRandom,
): NoteVoice {
  switch (layer.wave) {
    case "sine":
    case "triangle":
    case "square":
    case "saw": {
      const oscillator = new Oscillator(layer.wave, sampleRate, layer.duty ?? 0.5);
      return { next: (hz, t) => oscillator.next(hz) * envelopeAt(envelope, t) };
    }
    case "noise":
      return { next: (_hz, t) => whiteNoise(noise) * envelopeAt(envelope, t) };
    case "pinkNoise": {
      const pink = new PinkNoise(noise);
      return { next: (_hz, t) => pink.next() * envelopeAt(envelope, t) };
    }
    case "modal": {
      const modal = new ModalVoice(layer.modes ?? [1], envelope, sampleRate);
      return { next: (hz, t) => modal.next(hz, t) };
    }
    case "fm": {
      const fm = new FmVoice(layer.fm?.ratio ?? 1, layer.fm?.index ?? 0, sampleRate);
      return {
        next: (hz, t) => {
          const level = envelopeAt(envelope, t);
          return fm.next(hz, level) * level;
        },
      };
    }
    case "kazoo": {
      const kazoo = new KazooVoice(formantHz, sampleRate);
      return { next: (hz, t) => kazoo.next(hz) * envelopeAt(envelope, t) };
    }
    case "pluck": {
      const pluck = new PluckVoice(sampleRate, noise);
      return { next: (hz, t) => pluck.next(hz) * envelopeAt(envelope, t) };
    }
  }
}
