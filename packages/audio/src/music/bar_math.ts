/**
 * Bar boundaries of the Music Clock (AUD-06, M15 contract §5.1, ADR 0098), pure: every layer
 * change, section switch and synced start happens on a boundary at least
 * `MUSIC_SWITCH_MARGIN_S` ahead of the audio clock.
 *
 * @module
 */

import { MUSIC_SWITCH_MARGIN_S } from "../audio_constants.ts";
import type { MusicClock } from "./music_clock.ts";

/** The first bar boundary whose time ≥ `nowS + MUSIC_SWITCH_MARGIN_S`, as a bar index. */
export function nextSwitchBar(clock: MusicClock, nowS: number): number {
  return clock.nextBarBeat(nowS + MUSIC_SWITCH_MARGIN_S) / clock.beatsPerBar;
}

/** Audio time of the start of bar `bar` (0-based), s. */
export function barTime(clock: MusicClock, bar: number): number {
  return clock.timeOf(bar * clock.beatsPerBar);
}

/** Length in seconds of `bars` bars starting at bar `bar` (follows tempo changes). */
export function barsSeconds(clock: MusicClock, bar: number, bars: number): number {
  return barTime(clock, bar + bars) - barTime(clock, bar);
}

/** The bar (0-based) a beat falls in. */
export function barOfBeat(beat: number, beatsPerBar: number): number {
  return Math.floor(beat / beatsPerBar);
}

/**
 * Audio time a synced start lands on: the clock's next beat or bar boundary at least
 * `MUSIC_SWITCH_MARGIN_S` ahead, or `nowS + MUSIC_SWITCH_MARGIN_S` for `"now"` and without a clock.
 */
export function syncTime(
  clock: MusicClock | null,
  nowS: number,
  sync: "now" | "beat" | "bar",
): number {
  const earliest = nowS + MUSIC_SWITCH_MARGIN_S;
  if (clock === null || sync === "now") return earliest;
  const beat = sync === "bar" ? clock.nextBarBeat(earliest) : clock.nextBeat(earliest);
  return clock.timeOf(beat);
}
