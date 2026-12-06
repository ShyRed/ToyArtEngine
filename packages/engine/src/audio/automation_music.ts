/**
 * `__toyart.audio.music` (M15 contract §11.3): the music state, stats, the last notes and changes,
 * the beat-timing log, a main-thread stall and the music calls by name, with JSON-safe results.
 * Like the rest of `__toyart.audio` it is built for every Game, so it stays small: the rings and
 * the beat log come from the lazy audio entry (`music_records.ts`) on the first record.
 *
 * @module
 */

import type {
  AudioResource,
  MidiPlayOptions,
  MusicLayerInfo,
  MusicScoreOptions,
  MusicStats,
  MusicStyleOptions,
} from "@toyart/audio";
import type { AutomationGuard } from "../automation_style.ts";
import { loadAudioLazy, loadedAudioLazy } from "./audio_lazy_types.ts";
import type {
  BeatLog,
  BeatLogEntry,
  MusicChangeEntry,
  MusicNoteEntry,
  MusicRecords,
} from "./music_records.ts";

/** How long `started()` waits for the current request, ms. */
export const MUSIC_START_TIMEOUT_MS = 20_000;
/** How often `started()` looks, ms. */
const MUSIC_START_POLL_MS = 50;

/** `__toyart.audio.music.state()`. */
export interface MusicAutomationState {
  readonly source: "none" | "track" | "score";
  readonly score: string | null;
  readonly section: string | null;
  readonly intensity: number;
  readonly bpm: number;
  readonly beatsPerBar: number;
  /** Fractional beat at the heard time; 0 when the clock does not run. */
  readonly beat: number;
  readonly layers: readonly MusicLayerInfo[];
}

/** `__toyart.audio.music` (M15 §11.3). */
export interface MusicAutomation {
  /** Source, score, section, intensity, tempo, beat and layers. */
  state(): MusicAutomationState;
  /** `game.audio.stats().music`. */
  stats(): MusicStats;
  /** The last 128 scheduled notes, oldest first. */
  recentNotes(): readonly MusicNoteEntry[];
  /** The last 64 layer changes and section switches, oldest first. */
  changes(): readonly MusicChangeEntry[];
  /** Starts recording `clock.onBeat` calls (a new log replaces a running one). */
  startBeatLog(): void;
  /** Stops recording and returns the calls: beat, atS, firedPerfMs and expectedPerfMs. */
  stopBeatLog(): readonly BeatLogEntry[];
  /** Blocks the main thread for `ms` (the stall test). */
  stall(ms: number): void;
  playStyle(style: string, options?: MusicStyleOptions): void;
  playMidi(id: string, options?: MidiPlayOptions): void;
  playScore(name: string, options?: MusicScoreOptions): void;
  setIntensity(value: number): void;
  setSection(name: string): void;
  /**
   * Resolves when the request made last through this object has started and its start is heard
   * (rejects after 20 s).
   */
  started(): Promise<void>;
}

/** Builds `__toyart.audio.music` over the Game's `audio` Resource. */
export function createMusicAutomation(
  audio: AudioResource,
  guard: AutomationGuard,
): MusicAutomation {
  const music = audio.music;
  let records: MusicRecords | null = null;
  let beatLog: { log: BeatLog; unsubscribe: () => void } | null = null;
  /** The score name the last request plays, or null before any request. */
  let expected: Promise<string> | null = null;
  /** Audio time of the last section record: a score's start reports its first section. */
  let lastSectionAtS = Number.NaN;
  const recordsNow = (): MusicRecords | null => {
    if (records !== null) return records;
    const lazy = loadedAudioLazy();
    if (lazy === null) {
      // A runtime attached without the engine's lazy entry: record from once it has loaded.
      loadAudioLazy().catch(() => {});
      return null;
    }
    return records = new lazy.MusicRecords();
  };
  audio.onMusicRecord({
    note: (record) => recordsNow()?.pushNote(record),
    change: (record) => {
      if (record.kind === "section") lastSectionAtS = record.atS;
      recordsNow()?.pushChange(record);
    },
  });
  const isStarted = (name: string | null): boolean =>
    music.clock.running && (name === null ? music.playing : music.score === name);
  /** True once audio time `atS` is heard (true when it cannot be told). */
  const isHeard = (atS: number): boolean => {
    const lazy = loadedAudioLazy();
    const context = audio.runtime?.context;
    if (Number.isNaN(atS) || lazy === null || context === undefined) return true;
    return lazy.outputTimestampClock(context).heardPerfMs(atS) <= performance.now();
  };

  return {
    state: () =>
      guard("audio.music.state", () => {
        const stats = audio.stats().music;
        const running = music.clock.running;
        return {
          source: stats.source,
          score: music.score,
          section: music.section,
          intensity: music.intensity,
          bpm: running ? music.clock.bpm : 0,
          beatsPerBar: running ? music.clock.beatsPerBar : 4,
          beat: running ? music.clock.beat : 0,
          layers: music.layers().map((layer) => ({ ...layer })),
        };
      }),
    stats: () => guard("audio.music.stats", () => ({ ...audio.stats().music })),
    recentNotes: () => guard("audio.music.recentNotes", () => records?.notes() ?? []),
    changes: () => guard("audio.music.changes", () => records?.changes() ?? []),
    startBeatLog: () =>
      guard("audio.music.startBeatLog", () => {
        beatLog?.unsubscribe();
        const lazy = loadedAudioLazy();
        const context = audio.runtime?.context;
        if (lazy === null || context === undefined) {
          throw new Error("the audio runtime is not running yet (wait for started())");
        }
        const log = new lazy.BeatLog(lazy.outputTimestampClock(context));
        beatLog = { log, unsubscribe: music.clock.onBeat(log.listener) };
      }),
    stopBeatLog: () =>
      guard("audio.music.stopBeatLog", () => {
        const current = beatLog;
        beatLog = null;
        if (current === null) return [];
        current.unsubscribe();
        return current.log.entries();
      }),
    stall: (ms) =>
      guard("audio.music.stall", () => {
        const end = performance.now() + ms;
        while (performance.now() < end) {
          // Busy-wait on purpose: the stall test blocks the main thread.
        }
      }),
    playStyle: (style, options = {}) =>
      guard("audio.music.playStyle", () => {
        music.playStyle(style, options);
        expected = loadAudioLazy().then((lazy) => {
          const seed = options.seed ??
            lazy.musicAreaSeed(options.worldSeed ?? 0, options.area ?? "default");
          return `style:${style}#${seed >>> 0}`;
        });
      }),
    playMidi: (id, options = {}) =>
      guard("audio.music.playMidi", () => {
        music.playMidi(id, options);
        expected = Promise.resolve(options.name ?? `midi:${id}`);
      }),
    playScore: (name, options) =>
      guard("audio.music.playScore", () => {
        music.playScore(name, options);
        expected = Promise.resolve(name);
      }),
    setIntensity: (value) => guard("audio.music.setIntensity", () => music.intensity = value),
    setSection: (name) => guard("audio.music.setSection", () => music.setSection(name)),
    started: () =>
      guard("audio.music.started", async () => {
        const name = expected === null ? null : await expected;
        const deadline = performance.now() + MUSIC_START_TIMEOUT_MS;
        // `music.score` names a score from the moment its start is scheduled, up to a bar before
        // it is heard; wait until the start (its first section record) is heard too.
        let startAtS = Number.NaN;
        const heard = (): boolean => {
          if (!isStarted(name)) return false;
          if (Number.isNaN(startAtS)) startAtS = lastSectionAtS;
          return isHeard(startAtS);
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
      }),
  };
}
