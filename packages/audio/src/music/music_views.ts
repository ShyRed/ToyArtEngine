/**
 * Two views of the runtime's music object (M15 contract §4.4, §15.3): the Music Clock read at the
 * heard time, and the target Music Zones drive.
 *
 * @module
 */

import type { MusicClockApi } from "../audio_api.ts";
import { audioErrors } from "../audio_errors.ts";
import type { MusicZoneTarget, ResolvedAudioFeel } from "../runtime/runtime_types.ts";
import type { BeatDispatcher } from "./beat_dispatcher.ts";
import type { HeardClock } from "./heard_time.ts";
import type { MusicRequest } from "./music_requests.ts";
import type { MusicTimeline } from "./music_timeline.ts";

/** What the Music Clock reads. */
export interface ClockViewSource {
  readonly heard: HeardClock;
  readonly timeline: MusicTimeline;
  /** True while the context runs. */
  running(): boolean;
  /** The beat dispatcher (read lazily: it may be created after the view). */
  dispatcher(): BeatDispatcher;
}

/** The Music Clock (`game.audio.music.clock`) at the heard time. */
export function createClockView(source: ClockViewSource): MusicClockApi {
  const { heard, timeline } = source;
  const heardClock = () => source.running() ? timeline.clockAt(heard.heardTime()) : null;
  return {
    get running() {
      return heardClock() !== null;
    },
    get bpm() {
      const clock = heardClock();
      return clock === null ? 0 : clock.bpmAt(Math.floor(clock.beatAt(heard.heardTime())));
    },
    get beatsPerBar() {
      return heardClock()?.beatsPerBar ?? 4;
    },
    get beat() {
      const clock = heardClock();
      return clock === null ? NaN : clock.beatAt(heard.heardTime());
    },
    timeOfBeat: (beat) => heardClock()?.timeOf(beat) ?? NaN,
    onBeat: (listener) => source.dispatcher().onBeat(listener),
    onSection: (listener) => source.dispatcher().onSection(listener),
  };
}

/** What the Music Zone target drives. */
export interface ZoneTargetSource {
  /** Performs a request without remembering it as the Game's. */
  perform(request: MusicRequest): void;
  /** The request the Game made last through the API, or null. */
  gameRequest(): MusicRequest | null;
  /** Reads and writes (clamped) the intensity. */
  intensity: number;
}

/**
 * The target Music Zones drive: the same calls as the API, without changing the Game's remembered
 * request; `resumeGameMusic` replays that request (or stops when there was none).
 */
export function createZoneTarget(source: ZoneTargetSource): MusicZoneTarget {
  const perform = (request: MusicRequest) => source.perform(request);
  return {
    playStyle: (style, options = {}) => perform({ kind: "style", style, options }),
    playMidi: (midi, options = {}) => {
      // The same check as the API: a zone of kind "midi" names a midi Asset (TAE9813).
      if (typeof midi === "string" && !midi.startsWith("midi.")) {
        throw audioErrors.notAMidiAsset({ ref: midi });
      }
      perform({ kind: "midi", midi, options });
    },
    play: (track, options = {}) => perform({ kind: "track", track, options }),
    playScore: (score, options = {}) => perform({ kind: "score", score, options }),
    stop: (options = {}) => perform({ kind: "stop", options }),
    get intensity() {
      return source.intensity;
    },
    set intensity(value: number) {
      source.intensity = value;
    },
    resumeGameMusic: () => perform(source.gameRequest() ?? { kind: "stop", options: {} }),
  };
}

/** The Audio Feel's `musicStyle`; null when the feel names none. */
export function feelStyle(feel: ResolvedAudioFeel): string | null {
  const style = feel.musicStyle;
  return typeof style === "string" && style !== "" ? style : null;
}

/** An intensity clamped to 0..1 (NaN → 0). */
export function clampIntensity(value: number): number {
  return value > 1 ? 1 : value > 0 ? value : 0;
}
