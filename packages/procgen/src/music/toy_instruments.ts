/**
 * The shipped Toy Instruments (AUD-09, M15 contract §6.1): the instrumentation of
 * docs/art-style/audio-style.md as SFX Presets. Each pitched preset sounds at its base note; the
 * note bank renders it at Pitch Zones with `pitchScale`. The voice types follow the contract's
 * table; envelopes, filters and gains are tuned by ear.
 *
 * @module
 */

import type { SfxPreset } from "../sfx/sfx_types.ts";
import { DRUM_PIECES } from "./instrument_check.ts";
import type { DrumToyInstrument, PitchedToyInstrument, ToyInstrument } from "./music_types.ts";
import { noteHz } from "./theory.ts";

export { DRUM_PIECES };

/** No per-play jitter: notes must stay in tune. */
const NO_JITTER = { pitch: 0, volumeDb: 0 } as const;

/** A preset of instrument notes (one voice per layer). */
function notePreset(name: string, doc: string, layers: SfxPreset["layers"]): SfxPreset {
  return { name, doc, layers, jitter: NO_JITTER, bus: "sfx" };
}

const C3 = noteHz(48);
const C4 = noteHz(60);
const C5 = noteHz(72);
const C6 = noteHz(84);

const musicBox: PitchedToyInstrument = {
  kind: "pitched",
  name: "musicBox",
  doc: "Music box tine: a bright FM bell with a fast decay.",
  preset: notePreset("musicBox", "A music box tine at C6.", [{
    wave: "fm",
    fm: { ratio: 3.5, index: 1.6 },
    envelope: { attackMs: 1, sustainMs: 0, decayMs: 900 },
    pitch: { startHz: C6 },
    filters: [{ type: "lowpass", hz: 9000 }],
  }]),
  baseNote: 84,
  range: [72, 96],
  sustain: false,
  gainDb: -3,
};

const xylophone: PitchedToyInstrument = {
  kind: "pitched",
  name: "xylophone",
  doc: "Xylophone: three wooden bar modes with a short decay.",
  preset: notePreset("xylophone", "A xylophone bar at C5.", [{
    wave: "modal",
    modes: [1, 3.93, 9.0],
    envelope: { attackMs: 0.5, sustainMs: 0, decayMs: 450 },
    pitch: { startHz: C5 },
    clickMs: 2,
  }]),
  baseNote: 72,
  range: [60, 96],
  sustain: false,
};

const marimba: PitchedToyInstrument = {
  kind: "pitched",
  name: "marimba",
  doc: "Marimba: warm wooden bar modes with a longer decay.",
  preset: notePreset("marimba", "A marimba bar at C4.", [{
    wave: "modal",
    modes: [1, 4, 9.9],
    envelope: { attackMs: 1, sustainMs: 0, decayMs: 1100 },
    pitch: { startHz: C4 },
    filters: [{ type: "lowpass", hz: 5000 }],
  }]),
  baseNote: 60,
  range: [45, 84],
  sustain: false,
};

const glockenspiel: PitchedToyInstrument = {
  kind: "pitched",
  name: "glockenspiel",
  doc: "Glockenspiel: bright metal bar modes that ring.",
  preset: notePreset("glockenspiel", "A glockenspiel bar at C6.", [{
    wave: "modal",
    modes: [1, 2.76, 5.4],
    envelope: { attackMs: 0.5, sustainMs: 0, decayMs: 1400 },
    pitch: { startHz: C6 },
  }]),
  baseNote: 84,
  range: [72, 96],
  sustain: false,
  gainDb: -4,
};

const toyPiano: PitchedToyInstrument = {
  kind: "pitched",
  name: "toyPiano",
  doc: "Toy piano: a struck metal tine with clangy upper modes.",
  preset: notePreset("toyPiano", "A toy piano tine at C5.", [{
    wave: "modal",
    modes: [1, 6.27, 17.55],
    envelope: { attackMs: 1, sustainMs: 0, decayMs: 1000 },
    pitch: { startHz: C5 },
    filters: [{ type: "lowpass", hz: 8000 }],
  }]),
  baseNote: 72,
  range: [55, 91],
  sustain: false,
};

const kazoo: PitchedToyInstrument = {
  kind: "pitched",
  name: "kazoo",
  doc: "Kazoo: a buzzing saw through a formant near 1.1 kHz, held.",
  preset: notePreset("kazoo", "A held kazoo note at C4.", [{
    wave: "kazoo",
    formantHz: 1100,
    envelope: { attackMs: 25, sustainMs: 1700, decayMs: 200, sustainLevel: 0.85 },
    pitch: { startHz: C4 },
    filters: [{ type: "lowpass", hz: 4000 }],
  }]),
  baseNote: 60,
  range: [48, 79],
  sustain: true,
  releaseMs: 90,
  gainDb: -6,
};

const flute: PitchedToyInstrument = {
  kind: "pitched",
  name: "flute",
  doc: "Flute: a sine with a gentle vibrato over band-passed breath noise, held.",
  preset: notePreset("flute", "A held flute note at C5.", [
    {
      wave: "sine",
      envelope: { attackMs: 60, sustainMs: 1650, decayMs: 250, sustainLevel: 0.9 },
      pitch: { startHz: C5, vibratoHz: 5, vibratoDepth: 0.004 },
    },
    {
      wave: "pinkNoise",
      gainDb: -18,
      envelope: { attackMs: 40, sustainMs: 1600, decayMs: 300, sustainLevel: 0.6 },
      filters: [{ type: "bandpass", hz: C5 * 2, q: 3 }],
    },
  ]),
  baseNote: 72,
  range: [60, 96],
  sustain: true,
  releaseMs: 120,
};

const pluck: PitchedToyInstrument = {
  kind: "pitched",
  name: "pluck",
  doc: "Plucked string: a Karplus-Strong string for ukulele chops and pizzicato.",
  preset: notePreset("pluck", "A plucked string at C4.", [{
    wave: "pluck",
    envelope: { attackMs: 1, sustainMs: 0, decayMs: 900 },
    pitch: { startHz: C4 },
    filters: [{ type: "lowpass", hz: 3500 }],
  }]),
  baseNote: 60,
  range: [40, 76],
  sustain: false,
};

const bass: PitchedToyInstrument = {
  kind: "pitched",
  name: "bass",
  doc: "Bass: a plucked string with a sine sub one octave down, short and bouncy.",
  preset: notePreset("bass", "A plucked bass note at C3.", [
    {
      wave: "pluck",
      envelope: { attackMs: 1, sustainMs: 0, decayMs: 700 },
      pitch: { startHz: C3 },
      filters: [{ type: "lowpass", hz: 1500 }],
    },
    {
      wave: "sine",
      gainDb: -6,
      envelope: { attackMs: 4, sustainMs: 60, decayMs: 500 },
      pitch: { startHz: C3 / 2 },
    },
  ]),
  baseNote: 48,
  range: [28, 60],
  sustain: false,
};

const pad: PitchedToyInstrument = {
  kind: "pitched",
  name: "pad",
  doc: "Soft pad: two detuned saws through a 2 kHz low-pass with a slow attack, held.",
  preset: notePreset("pad", "A held pad note at C4.", [
    {
      wave: "saw",
      envelope: { attackMs: 350, sustainMs: 1250, decayMs: 380, sustainLevel: 0.8 },
      pitch: { startHz: C4 },
      filters: [{ type: "lowpass", hz: 2000 }],
    },
    {
      wave: "saw",
      envelope: { attackMs: 350, sustainMs: 1250, decayMs: 380, sustainLevel: 0.8 },
      pitch: { startHz: C4 * Math.pow(2, 8 / 1200) },
      filters: [{ type: "lowpass", hz: 2000 }],
    },
  ]),
  baseNote: 60,
  range: [36, 84],
  sustain: true,
  releaseMs: 300,
  gainDb: -8,
};

/** The felt drum kit: soft, low-passed toy percussion. */
const FELT_PIECES: Readonly<Record<string, SfxPreset>> = {
  kick: notePreset("feltKick", "Soft kick: a sine body dropping from 120 Hz with a felt click.", [{
    wave: "sine",
    envelope: { attackMs: 1, sustainMs: 10, decayMs: 200 },
    pitch: { startHz: 120, slideTo: 0.45 },
    clickMs: 3,
  }]),
  snare: notePreset("feltSnare", "Felt snare: band-passed noise over a short 200 Hz body.", [
    {
      wave: "noise",
      envelope: { attackMs: 1, sustainMs: 0, decayMs: 140 },
      filters: [{ type: "bandpass", hz: 1800, q: 0.8 }],
    },
    {
      wave: "sine",
      gainDb: -4,
      envelope: { attackMs: 1, sustainMs: 0, decayMs: 80 },
      pitch: { startHz: 200, slideTo: 0.8 },
    },
  ]),
  shaker: notePreset("feltShaker", "Shaker: a short burst of high-passed noise.", [{
    wave: "noise",
    envelope: { attackMs: 8, sustainMs: 0, decayMs: 60 },
    filters: [{ type: "highpass", hz: 5000 }],
  }]),
  tomLow: notePreset("feltTomLow", "Low felt tom: a sine dropping from 140 Hz.", [{
    wave: "sine",
    envelope: { attackMs: 1, sustainMs: 0, decayMs: 260 },
    pitch: { startHz: 140, slideTo: 0.7 },
    clickMs: 2,
  }]),
  tomHigh: notePreset("feltTomHigh", "High felt tom: a sine dropping from 220 Hz.", [{
    wave: "sine",
    envelope: { attackMs: 1, sustainMs: 0, decayMs: 200 },
    pitch: { startHz: 220, slideTo: 0.7 },
    clickMs: 2,
  }]),
  woodblock: notePreset("feltWoodblock", "Woodblock: three short wooden modes.", [{
    wave: "modal",
    modes: [1, 2.76, 5.4],
    envelope: { attackMs: 0.5, sustainMs: 0, decayMs: 90 },
    pitch: { startHz: 1100 },
  }]),
  clap: notePreset("feltClap", "Soft clap: three or four quick band-passed noise grains.", [{
    wave: "noise",
    envelope: { attackMs: 1, sustainMs: 2, decayMs: 12 },
    grains: { count: [3, 4], lengthMs: [10, 15], spanMs: 45 },
    filters: [{ type: "bandpass", hz: 1500, q: 1.2 }],
  }]),
  triangle: notePreset("feltTriangle", "Triangle: high inharmonic metal modes that ring.", [{
    wave: "modal",
    modes: [1, 2.32, 4.25, 6.63],
    envelope: { attackMs: 0.5, sustainMs: 0, decayMs: 1200 },
    pitch: { startHz: 2400 },
  }]),
};

const feltDrums: DrumToyInstrument = {
  kind: "drums",
  name: "feltDrums",
  doc: "Felt drum kit: kick, snare, shaker, two toms, woodblock, clap and triangle.",
  pieces: Object.fromEntries(DRUM_PIECES.map((piece) => [piece, FELT_PIECES[piece]])) as Record<
    (typeof DRUM_PIECES)[number],
    SfxPreset
  >,
  gainDb: -2,
};

/** Every shipped Toy Instrument by name. */
export const TOY_INSTRUMENTS: Readonly<Record<string, ToyInstrument>> = Object.freeze({
  musicBox,
  xylophone,
  marimba,
  glockenspiel,
  toyPiano,
  kazoo,
  flute,
  pluck,
  bass,
  pad,
  feltDrums,
});
