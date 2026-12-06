/**
 * The General MIDI mapping (AUD-09, M15 contract §8.4): each of the 128 GM programs plays on the
 * nearest Toy Instrument, and GM percussion keys play the felt drum kit's pieces.
 *
 * @module
 */

import type { DrumPiece } from "./music_types.ts";

/** The Toy Instrument of each GM family of eight programs (programs 0..127, 0-based). */
const FAMILY_INSTRUMENTS: readonly string[] = [
  "toyPiano", // 0–7 piano
  "glockenspiel", // 8–15 chromatic percussion (exceptions below)
  "pad", // 16–23 organ
  "pluck", // 24–31 guitar
  "bass", // 32–39 bass
  "pad", // 40–47 strings
  "pad", // 48–55 ensemble
  "kazoo", // 56–63 brass
  "kazoo", // 64–71 reed
  "flute", // 72–79 pipe
  "kazoo", // 80–87 synth lead
  "pad", // 88–95 synth pad
  "pad", // 96–103 synth effects
  "pluck", // 104–111 ethnic
  "marimba", // 112–119 percussive
  "glockenspiel", // 120–127 sound effects
];

/** Programs that leave their family's instrument. */
const PROGRAM_EXCEPTIONS: Readonly<Record<number, string>> = {
  10: "musicBox", // music box
  12: "marimba",
  13: "xylophone",
  15: "pluck", // dulcimer
  21: "kazoo", // accordion
  22: "kazoo", // harmonica
  23: "kazoo", // bandoneon
  45: "pluck", // pizzicato strings
  46: "pluck", // harp
  47: "marimba", // timpani
  55: "xylophone", // orchestra hit
  68: "flute", // oboe
  71: "flute", // clarinet
  80: "flute", // square lead
  82: "flute", // calliope lead
  83: "flute", // chiff lead
  98: "glockenspiel", // crystal
  108: "musicBox", // kalimba
  109: "kazoo", // bagpipe
  110: "pad", // fiddle
  111: "kazoo", // shanai
  112: "musicBox", // tinkle bell
  113: "xylophone", // agogo
  114: "marimba", // steel drums
  115: "xylophone", // woodblock
};

/**
 * The Toy Instrument a General MIDI program (0-based, 0..127) plays on, by family with the
 * contract's exceptions (celesta, glockenspiel, vibraphone and bells → `glockenspiel`; music box
 * and kalimba → `musicBox`; plucked strings → `pluck`; flutes → `flute`; reeds and brass →
 * `kazoo`; ...). Other numbers wrap into 0..127 (`program & 127`).
 */
export function gmProgramInstrument(program: number): string {
  const index = Math.trunc(program) & 127;
  return PROGRAM_EXCEPTIONS[index] ?? FAMILY_INSTRUMENTS[index >> 3];
}

/** GM percussion keys by drum piece; any other key plays the shaker. */
const DRUM_KEY_PIECES: Readonly<Record<number, DrumPiece>> = {
  35: "kick",
  36: "kick",
  38: "snare",
  40: "snare",
  37: "clap",
  39: "clap",
  42: "shaker",
  44: "shaker",
  46: "shaker",
  54: "shaker",
  69: "shaker",
  70: "shaker",
  41: "tomLow",
  43: "tomLow",
  45: "tomLow",
  47: "tomLow",
  48: "tomHigh",
  50: "tomHigh",
  75: "woodblock",
  76: "woodblock",
  77: "woodblock",
  49: "triangle",
  51: "triangle",
  52: "triangle",
  53: "triangle",
  55: "triangle",
  57: "triangle",
  59: "triangle",
  80: "triangle",
  81: "triangle",
};

/** The drum piece a General MIDI percussion key (channel 10) plays; unknown keys → `shaker`. */
export function gmDrumPiece(key: number): DrumPiece {
  return DRUM_KEY_PIECES[key] ?? "shaker";
}

/** The GM percussion key the sequencer writes for each drum piece. */
export const GM_DRUM_KEYS: Readonly<Record<DrumPiece, number>> = Object.freeze({
  kick: 36,
  snare: 38,
  shaker: 42,
  tomLow: 45,
  tomHigh: 50,
  woodblock: 76,
  clap: 39,
  triangle: 81,
});
