/**
 * The public audio API `game.audio` (M14 contract §3, §5.1, §6.1, §8, §16.1): the facade every Game
 * gets, before and after the lazy runtime loads, browser and headless alike.
 *
 * @module
 */

import type { SfxPreset } from "@toyart/procgen";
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

/** `game.audio.music` (§8). */
export interface MusicApi {
  /** Plays an `audio` Asset on the music bus (TAE9804 for sfx/feel references). */
  play(track: SoundRef, options?: MusicPlayOptions): void;
  stop(options?: { readonly fadeS?: number }): void;
  readonly track: SoundRef | null;
  readonly playing: boolean;
  /** Seconds into the current track, NaN when none. */
  readonly positionS: number;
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
