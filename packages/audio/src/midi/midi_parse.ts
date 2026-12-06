/**
 * The Standard MIDI File parser (AST-06, M15 contract §8.3). Seed stub: stream B2 replaces it.
 *
 * @module
 */

import type { MidiSong } from "./midi_types.ts";

/** Parses a Standard MIDI File (TAE9811 with the reason and byte offset). */
export function parseMidi(_bytes: Uint8Array): MidiSong {
  throw new Error("parseMidi: not implemented yet (M15 stream B2)");
}
