/**
 * The public audio API `game.audio` (M14 contract §3, §5.1, §6.1, §8, §16.1): the facade every Game
 * gets, before and after the lazy runtime loads, browser and headless alike.
 *
 * @module
 */

import type { MusicScore, MusicStyle, SfxPreset, ToyInstrument } from "@toyart/procgen";
import type { MidiScoreOptions } from "./midi/midi_types.ts";
import type {
  AudioState,
  AudioStats,
  BusName,
  CaptionCue,
  DuckRule,
  MixSnapshot,
  PlayBusName,
  PlayOptions,
  SoundId,
  SoundRef,
} from "./audio_types.ts";
import type { SfxApi, SynthApi } from "./runtime/runtime_types.ts";

/** Seams of the lifecycle, injectable for tests (§3). */
export interface AudioLifecycleEnvironment {
  readonly window: Pick<Window, "addEventListener" | "removeEventListener"> | null;
  readonly document:
    | Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">
    | null;
  /** Default `globalThis.AudioContext`; null = unavailable. */
  readonly createContext: (() => AudioContext) | null;
}

/** `createGame({ audio })` (§16.1). */
export interface AudioOptions {
  /** Default MAX_VOICES (32); Quality low uses min(maxVoices, MAX_VOICES_LOW). At most 63. */
  readonly maxVoices?: number;
  /** Replaces DEFAULT_DUCK_RULES. */
  readonly ducking?: readonly DuckRule[];
  /** Adds or replaces Mix Snapshots by name. */
  readonly snapshots?: Readonly<Record<string, MixSnapshot>>;
  /** Game SFX Presets (the Project Definition's `sfxPresets` are appended by the engine). */
  readonly sfxPresets?: readonly SfxPreset[];
  /** Default true; false forces the main-thread SFX render. */
  readonly synthWorklet?: boolean;
  /** Game Music Styles (M15 §11.1); the Project Definition's are appended by the engine. */
  readonly musicStyles?: readonly MusicStyle[];
  /** Game Toy Instruments (M15 §11.1). */
  readonly musicInstruments?: readonly ToyInstrument[];
  /** Game Music Scores (M15 §11.1). */
  readonly musicScores?: readonly MusicScore[];
  /** Test seam (§3); default: the browser's window, document and AudioContext. */
  readonly environment?: AudioLifecycleEnvironment;
}

/** One Bus's controls (§5.1). */
export interface BusControl {
  readonly name: BusName;
  /** The Game's own trim, dB (default 0); combined with settings, Audio Feel and snapshot. */
  volumeDb: number;
  muted: boolean;
  /** Effective gain in dB after all stages (-Infinity when silent). */
  readonly effectiveDb: number;
}

/** `game.audio.mixer` (§5). */
export interface MixerApi {
  bus(name: BusName): BusControl;
  /** Replaces the duck rules. */
  setDucking(rules: readonly DuckRule[]): void;
  defineSnapshot(name: string, snapshot: MixSnapshot): void;
  /** One active snapshot, faded over `fadeS` (default 0.3); unknown name TAE9806. */
  setSnapshot(name: string | null, options?: { readonly fadeS?: number }): void;
  readonly snapshot: string | null;
  /** Sums every Bus to mono at the master (A11Y-10). */
  mono: boolean;
}

/** Options of `game.audio.music.play` (§8). */
export interface MusicPlayOptions {
  /** Crossfade, s; default 1.5. */
  readonly fadeS?: number;
  /** Default "bar". */
  readonly sync?: "now" | "beat" | "bar";
  readonly volumeDb?: number;
  /** Default true. */
  readonly loop?: boolean;
  /** Offset into the track, s. */
  readonly startS?: number;
}

/** Options of `game.audio.music.playScore` (M15 §9.1). */
export interface MusicScoreOptions {
  /** Crossfade from the current music, s (default 1.5). */
  readonly fadeS?: number;
  /** Start on the current music's next beat or bar (default "bar"), or now. */
  readonly sync?: "now" | "beat" | "bar";
  readonly volumeDb?: number;
  /** First Music Section (default the score's `start`). */
  readonly section?: string;
  /** Sets `intensity` when the score starts. */
  readonly intensity?: number;
}

/** Options of `game.audio.music.playStyle` (M15 §9.1). */
export interface MusicStyleOptions extends MusicScoreOptions {
  /** Song seed; default musicAreaSeed(worldSeed, area). */
  readonly seed?: number;
  /** Area name for the seed (default "default"). */
  readonly area?: string;
  /** Default 0. */
  readonly worldSeed?: number;
}

/** Options of `game.audio.music.playMidi` (M15 §9.1). */
export interface MidiPlayOptions extends MusicScoreOptions, MidiScoreOptions {}

/** One Music Layer of the current score (M15 §9.1). */
export interface MusicLayerInfo {
  readonly name: string;
  /** On at the heard time. */
  readonly active: boolean;
  /** `setLayer` override, or null (follows intensity). */
  readonly override: boolean | null;
  readonly threshold: number | null;
}

/** One heard beat, passed to `clock.onBeat` listeners (M15 §4.4). The object is reused. */
export interface MusicBeatEvent {
  /** Beat index since the music started. */
  readonly beat: number;
  readonly bar: number;
  readonly beatInBar: number;
  readonly downbeat: boolean;
  readonly section: string | null;
  /** Audio time of the beat, s. */
  readonly atS: number;
  /** How late the call is against the heard time of the beat, ms (≥ 0 when late). */
  readonly lateMs: number;
}

/** A heard Music Section change, passed to `clock.onSection` listeners (M15 §4.4). */
export interface MusicSectionEvent {
  readonly section: string;
  readonly previous: string | null;
  readonly bar: number;
  readonly atS: number;
}

/** The Music Clock (M15 §4.4). */
export interface MusicClockApi {
  /** True while music with a tempo plays (a score, or a track with `bpm`). */
  readonly running: boolean;
  readonly bpm: number;
  readonly beatsPerBar: number;
  /** Fractional beat at the heard time (NaN when not running). */
  readonly beat: number;
  /** Audio time of a beat of the current music (NaN when not running). */
  timeOfBeat(beat: number): number;
  /** Called for every heard beat, once and in order; returns the unsubscribe function. */
  onBeat(listener: (event: MusicBeatEvent) => void): () => void;
  /** Called when the heard Music Section changes; returns the unsubscribe function. */
  onSection(listener: (event: MusicSectionEvent) => void): () => void;
}

/** What `game.audio.music.prepare` accepts (M15 §9.1). */
export type MusicPrepareTarget =
  | MusicScore
  | string
  | { readonly style: string; readonly options?: MusicStyleOptions };

/** `game.audio.music` (M14 §8, M15 §9). */
export interface MusicApi {
  /** Plays an `audio` Asset on the music bus (TAE9804 for sfx/feel references). */
  play(track: SoundRef, options?: MusicPlayOptions): void;
  /** Fades out whatever plays (a track or a score). */
  stop(options?: { readonly fadeS?: number }): void;
  readonly track: SoundRef | null;
  /** True while a track or a score plays. */
  readonly playing: boolean;
  /** Seconds into the current track or score, NaN when none. */
  readonly positionS: number;
  /** Plays a Music Score (a score object or a defined score's name). */
  playScore(score: MusicScore | string, options?: MusicScoreOptions): void;
  /** Generates and plays a song of a Music Style; default the active Audio Feel's `musicStyle`. */
  playStyle(style?: string, options?: MusicStyleOptions): void;
  /** Plays a `midi.*` Asset or MIDI file bytes through the Toy Instruments. */
  playMidi(midi: string | Uint8Array, options?: MidiPlayOptions): void;
  /** Renders notes and decodes stems ahead of a play; resolves when ready (at once when unavailable). */
  prepare(music: MusicPrepareTarget): Promise<void>;
  /** Defines a Game Music Score (TAE7962). */
  defineScore(score: MusicScore): void;
  /** Defines a Game Music Style (TAE7960); replaces a style of the same name. */
  defineStyle(style: MusicStyle): void;
  /** Defines a Game Toy Instrument (TAE7961); replaces one of the same name. */
  defineInstrument(instrument: ToyInstrument): void;
  /** Intensity target 0..1 (clamped); layer changes on the next bar boundary. */
  intensity: number;
  /** Switches Music Section on the next bar boundary (TAE9810 when unknown). */
  setSection(name: string): void;
  /** Heard section of the current score; null for tracks and when silent. */
  readonly section: string | null;
  /** Forces a layer on or off from the next boundary; null returns it to intensity. */
  setLayer(name: string, on: boolean | null): void;
  /** Layers of the current score (empty for tracks). */
  layers(): readonly MusicLayerInfo[];
  /** Name of the current score; null for tracks and when silent. */
  readonly score: string | null;
  readonly clock: MusicClockApi;
}

/** `game.audio` (§6.1). */
export interface AudioApi {
  readonly state: AudioState;
  /** Resolves when the runtime has loaded (or immediately when unavailable). */
  readonly ready: Promise<void>;
  onStateChange(listener: (state: AudioState) => void): () => void;
  /** Plays a Sound Reference; 0 = not played (locked, refused, unavailable). */
  play(sound: SoundRef, options?: PlayOptions): SoundId;
  stop(id: SoundId, fadeS?: number): void;
  stopAll(options?: { readonly bus?: PlayBusName; readonly fadeS?: number }): void;
  isPlaying(id: SoundId): boolean;
  setVolume(id: SoundId, volumeDb: number, fadeS?: number): void;
  setPitch(id: SoundId, pitch: number, fadeS?: number): void;
  /** Loads and decodes (Assets) or renders (presets) ahead of the first play. */
  preload(sounds: readonly SoundRef[]): Promise<void>;
  readonly mixer: MixerApi;
  readonly music: MusicApi;
  readonly sfx: SfxApi;
  readonly synth: SynthApi;
  onCaption(listener: (cue: CaptionCue) => void): () => void;
  /** Voices, pool and decode stats for tests and the dev panel. */
  stats(): AudioStats;
}
