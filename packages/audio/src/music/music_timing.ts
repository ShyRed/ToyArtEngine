/**
 * Music timing (AUD-05, M14 contract §8), pure: loop points from `import.audio` settings, the
 * position on a looping track's timeline and the next beat or bar boundary for synced starts.
 *
 * @module
 */

import { DEFAULT_BEATS_PER_BAR } from "../audio_constants.ts";
import type { AudioImportSettings } from "../assets/audio_clip.ts";

/** A loop region on a track, s. */
export interface LoopPoints {
  readonly startS: number;
  readonly endS: number;
}

/** Seconds per beat (`unit` "beat") or bar (`unit` "bar"). */
export function unitSeconds(bpm: number, beatsPerBar: number, unit: "beat" | "bar"): number {
  const beat = 60 / bpm;
  return unit === "bar" ? beat * Math.max(1, beatsPerBar) : beat;
}

/**
 * Loop points of a track: `loopStartS`/`loopEndS`, else bars (`loopStartBar`/`loopEndBar` ×
 * `beatsPerBar` × 60 / `bpm`), else the whole file (`durationS`). Values are clamped into the file
 * and an empty region falls back to the whole file.
 */
export function musicLoopPoints(settings: AudioImportSettings, durationS: number): LoopPoints {
  const bpm = settings.bpm;
  const bar = bpm !== undefined && bpm > 0
    ? unitSeconds(bpm, settings.beatsPerBar ?? DEFAULT_BEATS_PER_BAR, "bar")
    : NaN;
  const pick = (seconds: number | undefined, bars: number | undefined, fallback: number) => {
    if (seconds !== undefined && Number.isFinite(seconds)) return seconds;
    if (bars !== undefined && Number.isFinite(bars) && Number.isFinite(bar)) return bars * bar;
    return fallback;
  };
  const startS = Math.min(
    Math.max(0, pick(settings.loopStartS, settings.loopStartBar, 0)),
    durationS,
  );
  const endS = Math.min(
    Math.max(0, pick(settings.loopEndS, settings.loopEndBar, durationS)),
    durationS,
  );
  return endS > startS ? { startS, endS } : { startS: 0, endS: durationS };
}

/**
 * The track position (s into the file) `elapsedS` after starting at `offsetS`, wrapping inside
 * `loop` once playback passes its end; null `loop` = no wrapping.
 */
export function trackPosition(elapsedS: number, offsetS: number, loop: LoopPoints | null): number {
  const position = offsetS + Math.max(0, elapsedS);
  if (loop === null || position < loop.endS) return position;
  const span = loop.endS - loop.startS;
  if (!(span > 0)) return position;
  return loop.startS + ((position - loop.startS) % span);
}

/**
 * The context time of the next beat or bar boundary of a track that started at `startedAt` (s,
 * context clock) from file position `offsetS`. Boundaries count from the file's start; on a
 * looping track the loop end is a boundary too (playback wraps there). Returns `nowS` when the
 * position is already on a boundary (within 1 ms) or `bpm` is not positive.
 */
export function nextBoundary(
  startedAt: number,
  nowS: number,
  bpm: number,
  beatsPerBar: number,
  unit: "beat" | "bar",
  loop: LoopPoints | null = null,
  offsetS = 0,
): number {
  if (!(bpm > 0)) return nowS;
  const step = unitSeconds(bpm, beatsPerBar, unit);
  const position = trackPosition(nowS - startedAt, offsetS, loop);
  const index = Math.ceil(position / step - 1e-3 / step);
  let boundary = index * step;
  if (loop !== null && boundary > loop.endS) boundary = loop.endS;
  return nowS + Math.max(0, boundary - position);
}
