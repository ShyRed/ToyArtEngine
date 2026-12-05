/**
 * The shipped SFX Presets (PROC-13, M14 contract §9.3): the 15 families of
 * docs/art-style/audio-style.md ("Procedural SFX families") plus `plasticClick` for plastic
 * impacts. Each follows its row's voice, envelope, pitch, shaping and jitter; where the data model
 * needs a choice the row leaves open, the comment says which.
 *
 * @module
 */

import type { SfxPreset } from "./sfx_types.ts";

/** C6 (the sparkle run's root), Hz. */
const C6 = 1046.5;
/** C5 (the power-up arpeggio's root), Hz. */
const C5 = 523.25;

const plink: SfxPreset = {
  name: "plink",
  doc: "Coin, small pickup, UI confirm: an FM bell and its fifth 60 ms later.",
  layers: [{
    wave: "fm",
    fm: { ratio: 3.5, index: 2 },
    envelope: { attackMs: 1, sustainMs: 10, decayMs: 180 },
    pitch: { startHz: [1200, 2000] },
    arpeggio: { semitones: [0, 7], stepMs: 60 },
    filters: [{ type: "lowpass", hz: 8000 }],
  }],
  jitter: { pitch: 0.04, volumeDb: 0 },
};

const pop: SfxPreset = {
  name: "pop",
  doc: "Bubble, spawn, balloon, item appear: a sine sliding up from 400 to 900 Hz with a click.",
  layers: [{
    wave: "sine",
    envelope: { attackMs: 1, sustainMs: 0, decayMs: 70 },
    pitch: { startHz: 400, slideTo: 900 / 400 },
    filters: [{ type: "highpass", hz: 150 }],
    clickMs: 5,
  }],
  jitter: { pitch: 0.08, volumeDb: 0 },
};

const boing: SfxPreset = {
  name: "boing",
  doc: "Jump, spring, bounce pad: a sine sliding from 180 to 520 Hz with a slowing vibrato.",
  layers: [{
    wave: "sine",
    envelope: { attackMs: 2, sustainMs: 40, decayMs: 260 },
    pitch: {
      startHz: 180,
      slideTo: 520 / 180,
      vibratoHz: 12,
      vibratoDepth: 0.06,
      vibratoEndRatio: 0.5,
    },
    filters: [{ type: "lowpass", hz: 4000 }],
  }],
  jitter: { pitch: 0.05, volumeDb: 0 },
};

/** The felt low-pass (900 Hz); the row's foam variant (1.6 kHz) is left to a Game preset. */
const feltThump: SfxPreset = {
  name: "feltThump",
  doc: "Footsteps on grass, soft landing, bump: filtered pink noise over a dropping sine body.",
  layers: [
    {
      wave: "pinkNoise",
      envelope: { attackMs: 2, sustainMs: 0, decayMs: 90 },
      filters: [{ type: "lowpass", hz: 900 }],
    },
    {
      wave: "sine",
      envelope: { attackMs: 2, sustainMs: 0, decayMs: 90 },
      pitch: { startHz: [90, 140], slideTo: 0.6 },
    },
  ],
  jitter: { pitch: 0.1, volumeDb: 2 },
};

const woodClack: SfxPreset = {
  name: "woodClack",
  doc: "Footsteps on wood, block hit, door: three wooden modes.",
  layers: [{
    wave: "modal",
    modes: [1, 2.76, 5.4],
    envelope: { attackMs: 0.5, sustainMs: 0, decayMs: 120 },
    pitch: { startHz: [500, 900] },
    filters: [{ type: "highpass", hz: 200 }],
  }],
  jitter: { pitch: 0.06, volumeDb: 0 },
};

/** Each grain fits this envelope's shape (2 / 6 / 22 ms) to its 15–40 ms length. */
const paperRustle: SfxPreset = {
  name: "paperRustle",
  doc: "Menus opening, leaves, paper-craft: 3–6 band-passed white-noise grains over 250 ms.",
  layers: [{
    wave: "noise",
    envelope: { attackMs: 2, sustainMs: 6, decayMs: 22 },
    grains: { count: [3, 6], lengthMs: [15, 40], spanMs: 250 },
    filters: [{ type: "bandpass", hz: [3000, 6000], q: 1.5 }],
  }],
  jitter: { pitch: 0, volumeDb: 0 },
};

/** The ±15 % sweep jitter is the per-play pitch jitter (it moves the whole sweep). */
const whoosh: SfxPreset = {
  name: "whoosh",
  doc: "Dash, swing, fast move: white noise through a band-pass sweeping from 600 to 2500 Hz.",
  layers: [{
    wave: "noise",
    envelope: { attackMs: 60, sustainMs: 40, decayMs: 160 },
    filters: [{ type: "bandpass", hz: 600, toHz: 2500, q: 2 }],
  }],
  jitter: { pitch: 0.15, volumeDb: 0 },
};

/** Six notes of the C pentatonic between C6 and E7, in a shuffled order per variant. */
const sparkle: SfxPreset = {
  name: "sparkle",
  doc: "Magic, secret, collectible shine: a pentatonic FM run from C6 to E7, 40 ms apart.",
  layers: [{
    wave: "fm",
    fm: { ratio: 7, index: 1.2 },
    envelope: { attackMs: 1, sustainMs: 0, decayMs: 300 },
    pitch: { startHz: C6 },
    arpeggio: { semitones: [0, 4, 7, 9, 12, 16], stepMs: 40, shuffle: true },
  }],
  jitter: { pitch: 0, volumeDb: 0 },
  reverbSendDb: 6,
};

const bonk: SfxPreset = {
  name: "bonk",
  doc:
    "Hit enemy, bump head, error: a duty-0.3 square and a wooden body falling from 320 to 200 Hz.",
  layers: [
    {
      wave: "square",
      duty: 0.3,
      envelope: { attackMs: 1, sustainMs: 20, decayMs: 140 },
      pitch: { startHz: 320, slideTo: 200 / 320 },
      filters: [{ type: "lowpass", hz: 2500 }],
    },
    {
      wave: "modal",
      modes: [1, 2.76],
      gainDb: -4,
      envelope: { attackMs: 1, sustainMs: 20, decayMs: 140 },
      pitch: { startHz: 320, slideTo: 200 / 320 },
      filters: [{ type: "lowpass", hz: 2500 }],
    },
  ],
  jitter: { pitch: 0.05, volumeDb: 0 },
};

const squeak: SfxPreset = {
  name: "squeak",
  doc: "Toy squeeze, small creature: a kazoo voice gliding 900 → 1400 → 1000 Hz.",
  layers: [{
    wave: "kazoo",
    formantHz: 1200,
    envelope: { attackMs: 5, sustainMs: 60, decayMs: 120 },
    pitch: { startHz: 900, slideVia: 1400 / 900, slideTo: 1000 / 900 },
  }],
  jitter: { pitch: 0.08, volumeDb: 0 },
};

const uiClick: SfxPreset = {
  name: "uiClick",
  doc: "Button press: one short 1800 Hz mode.",
  layers: [{
    wave: "modal",
    modes: [1],
    envelope: { attackMs: 0.5, sustainMs: 0, decayMs: 40 },
    pitch: { startHz: 1800 },
    filters: [{ type: "highpass", hz: 600 }],
  }],
  jitter: { pitch: 0.03, volumeDb: 0 },
  bus: "ui",
};

const uiTick: SfxPreset = {
  name: "uiTick",
  doc: "Hover, slider step: a 25 ms sine tick at 2600 Hz.",
  layers: [{
    wave: "sine",
    envelope: { attackMs: 0.5, sustainMs: 0, decayMs: 25 },
    pitch: { startHz: 2600 },
  }],
  jitter: { pitch: 0.02, volumeDb: 0 },
  bus: "ui",
};

/** The bubbles are pop-like grains (±3 semitones around 600–1000 Hz spans the 500–1200 Hz row). */
const splash: SfxPreset = {
  name: "splash",
  doc: "Gel water entry: wobbling low-passed noise with 3–6 bubble pops.",
  layers: [
    {
      wave: "noise",
      envelope: { attackMs: 5, sustainMs: 30, decayMs: 300 },
      filters: [{ type: "lowpass", hz: 3000 }],
      wobble: { hz: 8, depth: 0.5 },
    },
    {
      wave: "sine",
      gainDb: -2,
      envelope: { attackMs: 1, sustainMs: 0, decayMs: 70 },
      pitch: { startHz: [600, 1000], slideTo: 2 },
      grains: { count: [3, 6], lengthMs: [40, 80], spanMs: 335 },
    },
  ],
  jitter: { pitch: 0, volumeDb: 0 },
};

/** "Slight chorus" is a second triangle 10 cents up at −6 dB; root ±2 semitones is pitch jitter 0.12. */
const powerUp: SfxPreset = {
  name: "powerUp",
  doc: "Upgrade, level up: a triangle major arpeggio 1-3-5-8 over two octaves in 50 ms steps.",
  layers: [
    {
      wave: "triangle",
      envelope: { attackMs: 2, sustainMs: 30, decayMs: 80 },
      pitch: { startHz: C5 },
      arpeggio: { semitones: [0, 4, 7, 12, 16, 19, 24], stepMs: 50 },
    },
    {
      wave: "triangle",
      gainDb: -6,
      envelope: { attackMs: 2, sustainMs: 30, decayMs: 80 },
      pitch: { startHz: C5 * Math.pow(2, 10 / 1200) },
      arpeggio: { semitones: [0, 4, 7, 12, 16, 19, 24], stepMs: 50 },
    },
  ],
  jitter: { pitch: 0.12, volumeDb: 0 },
};

const hurt: SfxPreset = {
  name: "hurt",
  doc: "Damage (never violent): a square sliding from 600 to 250 Hz with a 20 Hz vibrato.",
  layers: [{
    wave: "square",
    envelope: { attackMs: 1, sustainMs: 30, decayMs: 200 },
    pitch: { startHz: 600, slideTo: 250 / 600, vibratoHz: 20, vibratoDepth: 0.05 },
    filters: [{ type: "lowpass", hz: 2000 }],
  }],
  jitter: { pitch: 0.05, volumeDb: 0 },
};

const plasticClick: SfxPreset = {
  name: "plasticClick",
  doc: "Plastic impacts: three bright, short modes.",
  layers: [{
    wave: "modal",
    modes: [1, 3.2, 6.1],
    envelope: { attackMs: 0.5, sustainMs: 0, decayMs: 60 },
    pitch: { startHz: [1400, 2200] },
    filters: [{ type: "highpass", hz: 400 }],
  }],
  jitter: { pitch: 0.06, volumeDb: 0 },
};

/** Every shipped SFX Preset by name (`sfx.<name>`): the 15 families plus `plasticClick`. */
export const SHIPPED_SFX_PRESETS: Readonly<Record<string, SfxPreset>> = Object.freeze({
  plink,
  pop,
  boing,
  feltThump,
  woodClack,
  paperRustle,
  whoosh,
  sparkle,
  bonk,
  squeak,
  uiClick,
  uiTick,
  splash,
  powerUp,
  hurt,
  plasticClick,
});
