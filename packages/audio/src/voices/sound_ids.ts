/**
 * SoundIds (M14 contract §6.1): `slot | (generation << 6)`, written as `slot + generation × 64`
 * so the 26-bit generation never reaches the sign bit. 0 means "not played"; an id whose slot has
 * moved to a later generation is stale and ignored.
 *
 * @module
 */

import { SOUND_ID_GENERATIONS, SOUND_ID_SLOTS } from "../audio_constants.ts";
import type { SoundId } from "../audio_types.ts";

/** The SoundId of `slot` at `generation` (≥ 1). */
export function makeSoundId(slot: number, generation: number): SoundId {
  return slot + generation * SOUND_ID_SLOTS;
}

/** The slot of a SoundId (-1 for 0 or a malformed id). */
export function soundIdSlot(id: SoundId): number {
  if (!Number.isInteger(id) || id < SOUND_ID_SLOTS) return -1;
  return id % SOUND_ID_SLOTS;
}

/** The generation after `generation` (wraps to 1, never 0). */
export function nextGeneration(generation: number): number {
  const next = generation + 1;
  return next >= SOUND_ID_GENERATIONS ? 1 : next;
}
