/**
 * MIDI Song → Music Score (AUD-09, M15 contract §8.3). Seed stub: stream B2 replaces it.
 *
 * @module
 */

import type { MusicScore } from "@toyart/procgen";
import type { MidiScoreOptions, MidiSong } from "./midi_types.ts";

/** One section "main" of whole bars, tempo map from the file, notes through the GM mapping. */
export function midiToScore(_song: MidiSong, _options?: MidiScoreOptions): MusicScore {
  throw new Error("midiToScore: not implemented yet (M15 stream B2)");
}
