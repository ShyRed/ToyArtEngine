/**
 * Writes the `musicTime` snapshot (AUD-07, M15 contract §4.2) in place from a Music Clock at the
 * heard time. Shared by the runtime (once per Frame for the engine's `audio.musicTime` System) and
 * anything that keeps a silent snapshot. Allocates nothing.
 *
 * @module
 */

import type { MusicClock } from "./music_clock.ts";
import type { MusicTime } from "./music_time.ts";

/**
 * The heard time and intensity a snapshot describes. A reused record: fractional numbers passed
 * as arguments to a call V8 does not inline are boxed into fresh heap numbers, fields are not.
 */
export interface MusicTimeInput {
  /** The heard time, s. */
  heardS: number;
  /** The intensity target, 0..1. */
  intensity: number;
}

/**
 * Fills `target` for `clock` at `input.heardS`; a null clock writes a silent snapshot
 * (`playing: false`, beat 0) that keeps the intensity and the time.
 */
export function writeMusicTime(
  target: MusicTime,
  clock: MusicClock | null,
  section: string | null,
  input: MusicTimeInput,
): void {
  const heardS = input.heardS;
  target.intensity = input.intensity;
  target.timeS = heardS;
  if (clock === null) {
    target.playing = false;
    target.bpm = 0;
    target.beat = 0;
    target.bar = 0;
    target.beatInBar = 0;
    target.beatPhase = 0;
    target.section = null;
    return;
  }
  const beat = Math.max(0, clock.beatAt(heardS));
  const whole = Math.floor(beat);
  const beatsPerBar = clock.beatsPerBar;
  const bar = Math.floor(whole / beatsPerBar);
  target.playing = true;
  target.bpm = clock.bpmAt(whole);
  target.beatsPerBar = beatsPerBar;
  target.beat = beat;
  target.bar = bar;
  target.beatInBar = whole - bar * beatsPerBar;
  target.beatPhase = beat - whole;
  target.section = section;
}
