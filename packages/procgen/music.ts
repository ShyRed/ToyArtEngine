/**
 * @toyart/procgen/music: the procedural music sequencer, Music Styles and the Toy Instrument bank
 * (PROC-14, AUD-09; M15 contract §6.1, §7, §8.4), loaded on demand.
 *
 * `generateSong(style, seed, overrides)` turns a Music Style into a playable Music Score with six
 * Music Layers; `hashSongNotes` fingerprints its notes; `musicAreaSeed` names the seed of a Game
 * World area. The entry also validates Music Styles, Toy Instruments and Music Scores (TAE7960–7962),
 * ships the two Music Styles and eleven Toy Instruments, maps General MIDI programs and percussion
 * keys to them, and exports the theory helpers (scales, note numbers, roman-numeral chords).
 *
 * Pure, DOM-free and worker-safe: it imports only core's seed, PRNG and error helpers by file and
 * the SFX types and checks. Eager modules never import it statically (the audio runtime loads it
 * with `import()`).
 *
 * @module
 */

export type * from "./src/music/music_types.ts";

// The sequencer (§7.2, §7.3).
export { generateSong } from "./src/music/generate_song.ts";
export { hashSongNotes } from "./src/music/song_hash.ts";
export { musicAreaSeed, songPartSeed } from "./src/music/music_seeds.ts";

// Validation (TAE7960–7962) and the errors.
export { validateMusicStyle } from "./src/music/style_check.ts";
export { validateToyInstrument } from "./src/music/instrument_check.ts";
export { validateMusicScore } from "./src/music/score_check.ts";
export { musicErrors } from "./src/music/music_errors.ts";

// Shipped data (§6.1, §7.4) and constants (§3.3).
export { SHIPPED_MUSIC_STYLES } from "./src/music/shipped_styles.ts";
export { DRUM_PIECES, TOY_INSTRUMENTS } from "./src/music/toy_instruments.ts";
export {
  DEFAULT_LAYER_THRESHOLDS,
  MUSIC_MAX_NOTES_PER_SECTION,
  STANDARD_LAYERS,
} from "./src/music/music_constants.ts";

// General MIDI (§8.4).
export { GM_DRUM_KEYS, gmDrumPiece, gmProgramInstrument } from "./src/music/gm_map.ts";

// Theory (§7.2).
export type { Chord } from "./src/music/theory.ts";
export {
  chordNotes,
  chordOf,
  foldIntoRange,
  isChordTone,
  NOTE_NAMES,
  noteHz,
  noteNumber,
  parseChord,
  PITCH_CLASSES,
  SCALE_NAMES,
  scaleNotes,
  SCALES,
} from "./src/music/theory.ts";
