/**
 * @toyart/procgen/music: the procedural music sequencer, Music Styles and the Toy Instrument bank
 * (PROC-14, AUD-09; M15 contract §6.1, §7, §8.4), loaded on demand.
 *
 * SEED STUB (M15 contract §15.1): the signatures are final, the bodies are placeholders so the
 * audio streams type-check. Stream A replaces this file and implements every export.
 *
 * @module
 */

import type {
  DrumPiece,
  MusicLayerName,
  MusicScore,
  MusicSong,
  MusicStyle,
  SongOverrides,
  ToyInstrument,
} from "./src/music/music_types.ts";

export type * from "./src/music/music_types.ts";

/** Default intensity thresholds of the six standard Music Layers (§3.3). */
export const DEFAULT_LAYER_THRESHOLDS: Readonly<Record<MusicLayerName, number | null>> = Object
  .freeze({ base: 0, rhythm: 0.2, melody: 0.4, sparkle: 0.6, tension: 0.8, world: null });

/** Generates a song; pure and deterministic. Seed stub: throws. */
export function generateSong(
  _style: MusicStyle,
  _seed: number,
  _overrides?: SongOverrides,
): MusicSong {
  throw new Error("generateSong: not implemented yet (M15 stream A)");
}

/** FNV-1a over the canonical note list. Seed stub: throws. */
export function hashSongNotes(_score: MusicScore): string {
  throw new Error("hashSongNotes: not implemented yet (M15 stream A)");
}

/** The seed of a Game World area. Seed stub: returns 0. */
export function musicAreaSeed(_worldSeed: number, _area: string): number {
  return 0;
}

/** Validates a Music Style (TAE7960). Seed stub: passes the value through. */
export function validateMusicStyle(value: unknown): MusicStyle {
  return value as MusicStyle;
}

/** Validates a Toy Instrument (TAE7961). Seed stub: passes the value through. */
export function validateToyInstrument(value: unknown): ToyInstrument {
  return value as ToyInstrument;
}

/** Validates a Music Score (TAE7962). Seed stub: passes the value through. */
export function validateMusicScore(value: unknown): MusicScore {
  return value as MusicScore;
}

/** Shipped Music Styles. Seed stub: empty. */
export const SHIPPED_MUSIC_STYLES: Readonly<Record<string, MusicStyle>> = Object.freeze({});

/** Shipped Toy Instruments. Seed stub: empty. */
export const TOY_INSTRUMENTS: Readonly<Record<string, ToyInstrument>> = Object.freeze({});

/** General MIDI program → Toy Instrument name. Seed stub: always "pluck". */
export function gmProgramInstrument(_program: number): string {
  return "pluck";
}

/** General MIDI percussion key → drum piece. Seed stub: always "shaker". */
export function gmDrumPiece(_key: number): DrumPiece {
  return "shaker";
}
