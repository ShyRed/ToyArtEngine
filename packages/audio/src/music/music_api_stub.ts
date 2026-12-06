/**
 * Seed stub of the M15 music API members (M15 contract §15.1) so the tree type-checks before stream
 * B1 implements them. Stream B1 deletes this file.
 *
 * @module
 */

import type { MusicClockApi, MusicLayerInfo } from "../audio_api.ts";

/** Throws: the member is not implemented yet. */
export function notYet(member: string): never {
  throw new Error(`game.audio.music.${member}: not implemented yet (M15 stream B1)`);
}

/** A stopped clock. */
export const STUB_MUSIC_CLOCK: MusicClockApi = {
  running: false,
  bpm: 0,
  beatsPerBar: 4,
  beat: NaN,
  timeOfBeat: () => NaN,
  onBeat: () => () => {},
  onSection: () => () => {},
};

/** No layers. */
export const NO_LAYERS: readonly MusicLayerInfo[] = [];
