/**
 * The parts of `__toyart.audio.music` (M15 contract §11.3) that only matter once the audio runtime
 * runs: starting the beat log and waiting until a music request's start is heard. They load with
 * the engine's lazy audio entry (`audio_lazy.ts`), so their code and texts stay out of a Game's
 * eager chunks; `automation_music.ts` keeps the small facade every Game builds.
 *
 * @module
 */

import type { AudioResource } from "@toyart/audio";
import { BeatLog, outputTimestampClock } from "./music_records.ts";

/** How long `started()` waits for the current request, ms. */
export const MUSIC_START_TIMEOUT_MS = 20_000;
/** How often `started()` looks, ms. */
const MUSIC_START_POLL_MS = 50;

/** A running beat log and how to stop it. */
export interface RunningBeatLog {
  readonly log: BeatLog;
  readonly unsubscribe: () => void;
}

/** Starts recording `clock.onBeat` calls; throws while the audio runtime is not running. */
export function startMusicBeatLog(audio: AudioResource): RunningBeatLog {
  const context = audio.runtime?.context;
  if (context === undefined) {
    throw new Error("the audio runtime is not running yet (wait for started())");
  }
  const log = new BeatLog(outputTimestampClock(context));
  return { log, unsubscribe: audio.music.clock.onBeat(log.listener) };
}

/**
 * Resolves when the music request for score `name` (null: any music) has started and its start
 * is heard; rejects after {@link MUSIC_START_TIMEOUT_MS}. `lastSectionAtS` gives the audio time
 * of the last section record: a score's start reports its first section.
 */
export async function waitForMusicStart(
  audio: AudioResource,
  name: string | null,
  lastSectionAtS: () => number,
): Promise<void> {
  const music = audio.music;
  const deadline = performance.now() + MUSIC_START_TIMEOUT_MS;
  // `music.score` names a score from the moment its start is scheduled, up to a bar before it is
  // heard; wait until the start (its first section record) is heard too.
  let startAtS = Number.NaN;
  const heard = (): boolean => {
    if (!music.clock.running || (name === null ? !music.playing : music.score !== name)) {
      return false;
    }
    if (Number.isNaN(startAtS)) startAtS = lastSectionAtS();
    const context = audio.runtime?.context;
    if (Number.isNaN(startAtS) || context === undefined) return true;
    return outputTimestampClock(context).heardPerfMs(startAtS) <= performance.now();
  };
  while (!heard()) {
    if (performance.now() > deadline) {
      throw new Error(
        `__toyart.audio.music.started(): ${name ?? "the music"} did not start within ${
          MUSIC_START_TIMEOUT_MS / 1000
        } s (audio is ${audio.state})`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, MUSIC_START_POLL_MS));
  }
}
