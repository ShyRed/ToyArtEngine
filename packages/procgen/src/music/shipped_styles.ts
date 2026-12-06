/**
 * The shipped Music Styles (PROC-14, M15 contract §7.4): `cozy-village` for the Diorama Style
 * Preset and `bouncy-meadow` for Storybook, the Audio Feel `musicStyle` values of the two
 * presets (docs/art-style/audio-style.md "Tempo, key and scale by mood").
 *
 * @module
 */

import type { MusicStyle, NoteName } from "./music_types.ts";

/** Bright, easy keys both styles draw from. */
const BRIGHT_KEYS: readonly NoteName[] = ["C", "F", "G", "D", "Bb"];
/** A, a varied A, a contrasting B, then A again. */
const SONG_FORM: readonly string[] = ["A", "A2", "B", "A"];
const HUMANIZE = { timingMs: 8, velocity: 0.1 } as const;

const cozyVillage: MusicStyle = {
  name: "cozy-village",
  doc: "Cozy village (Diorama): unhurried marimba tunes over a soft pad, light swing.",
  bpm: [84, 100],
  beatsPerBar: 4,
  swing: 0.55,
  humanize: HUMANIZE,
  keys: BRIGHT_KEYS,
  scales: ["major", "majorPentatonic"],
  progressions: [
    ["I", "V", "vi", "IV"],
    ["I", "IV", "V", "IV"],
    ["I", "vi", "ii", "V"],
  ],
  form: SONG_FORM,
  sectionBars: 8,
  layers: {
    base: { instruments: ["pad", "bass"], density: 0.5 },
    rhythm: { instruments: ["feltDrums", "pluck"], density: 0.5 },
    melody: { instruments: ["marimba"], density: 0.55 },
    sparkle: { instruments: ["musicBox"], density: 0.4, gainDb: -3 },
    tension: { instruments: ["xylophone"], density: 0.6, gainDb: -4 },
    world: { instruments: ["toyPiano"] },
  },
  melody: {
    stepwise: 0.7,
    thirds: 0.25,
    leaps: 0.05,
    rangeSemitones: 17,
    low: 60,
    high: 84,
    syncopation: 0.3,
  },
};

const bouncyMeadow: MusicStyle = {
  name: "bouncy-meadow",
  doc: "Bouncy meadow (Storybook): springy xylophone tunes with woodblock and kazoo, more swing.",
  bpm: [112, 132],
  beatsPerBar: 4,
  swing: 0.58,
  humanize: HUMANIZE,
  keys: BRIGHT_KEYS,
  scales: ["major", "mixolydian"],
  progressions: [
    ["I", "IV", "V", "IV"],
    ["I", "bVII", "IV", "I"],
    ["I", "V", "vi", "IV"],
  ],
  form: SONG_FORM,
  sectionBars: 8,
  layers: {
    base: { instruments: ["pad", "bass"], density: 0.6 },
    rhythm: { instruments: ["feltDrums", "pluck"], density: 0.7 },
    melody: { instruments: ["xylophone"], density: 0.65 },
    sparkle: { instruments: ["glockenspiel"], density: 0.45, gainDb: -3 },
    tension: { instruments: ["kazoo"], density: 0.6, gainDb: -6 },
    world: { instruments: ["toyPiano"] },
  },
  melody: {
    stepwise: 0.7,
    thirds: 0.25,
    leaps: 0.05,
    rangeSemitones: 17,
    low: 64,
    high: 88,
    syncopation: 0.45,
  },
};

/** Every shipped Music Style by name. */
export const SHIPPED_MUSIC_STYLES: Readonly<Record<string, MusicStyle>> = Object.freeze({
  "cozy-village": cozyVillage,
  "bouncy-meadow": bouncyMeadow,
});
