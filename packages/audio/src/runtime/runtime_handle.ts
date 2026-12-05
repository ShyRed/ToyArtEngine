/**
 * The seam between the eager audio shell (facade, lifecycle, Plugin) and the lazy runtime
 * (`@toyart/audio/runtime`). Types only: nothing here pulls runtime code into eager chunks.
 *
 * Whoever loads the runtime module passes it to the `audio` Resource:
 *
 * ```ts
 * import("@toyart/audio/runtime").then((runtime) => world.resource("audio").attach(runtime));
 * ```
 *
 * The Resource creates the runtime with {@link AudioRuntimeFactory.createAudioRuntime} as soon as
 * both the module and the unlocked `AudioContext` exist.
 *
 * @module
 */

import type { AssetManifestEntry } from "@toyart/assets";
import type { Logger, Query, World } from "@toyart/core";
import type { SfxPreset } from "@toyart/procgen";
import type { MixerApi, MusicApi } from "../audio_api.ts";
// The audioSource ComponentTypes augmentation (types only).
import type {} from "../components/audio_source.ts";
import type {
  AudioStats,
  BusName,
  CaptionCue,
  DuckRule,
  ListenerPose,
  MixSnapshot,
  PlayBusName,
  PlayOptions,
  SoundId,
  SoundRef,
} from "../audio_types.ts";
import type {
  ContactImpactEvent,
  CreateSoundSources,
  ImpactBodyInfo,
  ResolvedAudioFeel,
  SfxApi,
  SynthApi,
} from "./runtime_types.ts";

/** Quality levels the runtime maps to the voice cap and the panning model (render's names). */
export type AudioQualityLevel = "low" | "medium" | "high";

/** The settings v2 `audio` section the engine glue applies (§15). */
export interface AudioSettingsInput {
  /** Linear 0..1 per Bus (master included); missing Buses keep their value. */
  readonly volumes?: Partial<Readonly<Record<BusName, number>>>;
  readonly mono?: boolean;
}

/** A counted reference to an `audio` Asset (the Asset registry's handle, structurally). */
export interface AudioClipHandle {
  readonly status: "loading" | "ready" | "failed" | "released";
  /** The `AudioClip` once ready. */
  readonly value: unknown;
  readonly error?: unknown;
  readonly ready: Promise<unknown>;
  release(): void;
}

/** Where the runtime gets `audio` Asset values (`world.resource("assets")` fits). */
export interface AudioClipSource {
  acquire(id: string): AudioClipHandle;
  /**
   * The manifest entry of an Asset (its `import.audio` settings give bus, loop and volume before
   * the bytes arrive); undefined when unknown.
   */
  entry?(id: string): AssetManifestEntry | undefined;
}

/** Options of `createAudioRuntime` (all optional). */
export interface AudioRuntimeOptions {
  /** Default MAX_VOICES (32), at most 63. */
  readonly maxVoices?: number;
  /** Default DEFAULT_DUCK_RULES. */
  readonly ducking?: readonly DuckRule[];
  /** Added to (or replacing) the shipped Mix Snapshots. */
  readonly snapshots?: Readonly<Record<string, MixSnapshot>>;
  readonly sfxPresets?: readonly SfxPreset[];
  /** Default true. */
  readonly synthWorklet?: boolean;
  /** Source of `audio` Assets; null = `audio.*` references are unknown. */
  readonly clips?: AudioClipSource | null;
  /** Default `getLogger("audio")`. */
  readonly log?: Logger;
  /** Receives every caption cue (the facade forwards them to `game.audio.onCaption`). */
  readonly onCaption?: (cue: CaptionCue) => void;
  /**
   * Creates the context that decodes while the live context is not running yet (ADR 0092: an
   * `OfflineAudioContext` needs no gesture). Default: `new OfflineAudioContext(1, 1, rate)` when the
   * global exists, else the live context.
   */
  readonly createOfflineContext?: ((sampleRate: number) => BaseAudioContext) | null;
  /** Base seed of per-voice jitter (default 0). */
  readonly seed?: number;
  /** Test seam: the sound sources factory (default: `createSoundSources`). */
  readonly createSources?: CreateSoundSources;
}

/** Runtime stats; the facade adds the lifecycle state. */
export type AudioRuntimeStats = Omit<AudioStats, "state">;

/**
 * What the eager shell calls on the runtime. Plays, mixer, music, sfx and synth back `game.audio`;
 * the rest is the engine glue's API (listener pose, Quality, Audio Feel, settings, impacts) and the
 * Plugin's delegating Systems (sources, frame update).
 */
export interface AudioRuntimeHandle {
  readonly context: BaseAudioContext;
  /** True between `setRunning(true)` and `setRunning(false)`. */
  readonly running: boolean;
  /**
   * The lifecycle reports whether the context runs; the first `true` starts pending loops, music,
   * beds and autoplay sources (their `delayS` counts from then).
   */
  setRunning(running: boolean): void;
  play(sound: SoundRef, options?: PlayOptions): SoundId;
  stop(id: SoundId, fadeS?: number): void;
  stopAll(options?: { readonly bus?: PlayBusName; readonly fadeS?: number }): void;
  isPlaying(id: SoundId): boolean;
  setVolume(id: SoundId, volumeDb: number, fadeS?: number): void;
  setPitch(id: SoundId, pitch: number, fadeS?: number): void;
  preload(sounds: readonly SoundRef[]): Promise<void>;
  readonly mixer: MixerApi;
  readonly music: MusicApi;
  readonly sfx: SfxApi;
  readonly synth: SynthApi;
  stats(): AudioRuntimeStats;
  /** Engine glue, once per Frame in preRender after the camera (§7.2). */
  setListenerPose(pose: ListenerPose): void;
  /** Engine glue: voice cap (`low`: min(maxVoices, 16)) and panning model (`high`: HRTF). */
  setQuality(level: AudioQualityLevel): void;
  /** Engine glue: the resolved Audio Feel whenever style's version changes (§13). */
  setFeel(feel: ResolvedAudioFeel): void;
  /** Engine glue: settings v2 volumes (the mixer's settings stage) and mono. */
  applySettings(settings: AudioSettingsInput): void;
  /** Plugin System `audio.sources`: starts, restarts, ramps and stops `audioSource` voices. */
  updateSources(world: World, sources: Query<"audioSource">): void;
  /** Plugin System `audio.frame`: reaps ended voices, updates spatial voices, zones and ambience. */
  updateFrame(world: World): void;
  /** Engine glue (postTick): physics `contactImpact` events for `impactSound` Entities. */
  handleImpacts(world: World, events: readonly ContactImpactEvent[], bodies: ImpactBodyInfo): void;
  /** Stops every voice and disconnects the graph. */
  dispose(): void;
}

/** The shape of the `@toyart/audio/runtime` module the shell needs. */
export interface AudioRuntimeFactory {
  createAudioRuntime(context: BaseAudioContext, options?: AudioRuntimeOptions): AudioRuntimeHandle;
}
