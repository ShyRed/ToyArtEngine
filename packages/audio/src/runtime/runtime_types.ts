/**
 * The internal seam between the audio runtime core (mixer, voices, spatial, music) and the sound
 * sources (SFX cache, worklet, reverb, zones, ambience, impacts), M14 contract §20.2. Owned by
 * the core; the sources are written against it.
 *
 * @module
 */

import type { CountedQueue, Entity, Logger, Vec3, World } from "@toyart/core";
import type { SfxPreset, SfxVariation } from "@toyart/procgen";
import type { CaptionCue, ListenerPose, PlayBusName, SoundId, SoundRef } from "../audio_types.ts";
import type {
  MidiPlayOptions,
  MusicPlayOptions,
  MusicScoreOptions,
  MusicStyleOptions,
} from "../audio_api.ts";

/** The Audio Feel fields the runtime reads (a structural subset of style's resolved `audio`). */
export interface ResolvedAudioFeel {
  readonly reverb: { readonly decayS: number; readonly wet: number };
  readonly buses: {
    readonly music: number;
    readonly sfx: number;
    readonly ui: number;
    readonly ambience: number;
  };
  readonly listener: "target" | "cameraPlane";
  readonly stereoWidth: number;
  readonly sfx: {
    readonly pitchSemitones: number;
    /** Sound Reference per SFX role (`feel.<role>`). */
    readonly roles: Readonly<Record<string, string>>;
  };
  /** Music Style id `playStyle()` uses by default (M15 §11.2); optional for M14-shaped feels. */
  readonly musicStyle?: string;
}

/** The mixer surface the sound sources use. */
export interface MixerNodes {
  /** The input node of a Bus. */
  busInput(bus: PlayBusName): AudioNode;
  /** Where voice reverb sends go (the reverb module connects it to its convolvers). */
  readonly reverbInput: AudioNode;
  /** Where the reverb returns (the master input). */
  readonly reverbReturn: AudioNode;
  /** Zone low-pass on sfx, ambience and voice; 0 = off. Combined with a snapshot's cutoff. */
  setZoneLowpass(hz: number): void;
}

/** A reserved-channel loop outside the voice pool (ambience beds). */
export interface BedChannel {
  setVolumeDb(volumeDb: number, rampS: number): void;
  stop(fadeS: number): void;
  readonly playing: boolean;
}

/** A play request after the Sound Reference and defaults are resolved (§6). */
export interface ResolvedPlay {
  /** Resolved sound key: Asset ID or "sfx.<name>". */
  readonly key: string;
  readonly bus: PlayBusName;
  readonly volumeDb: number;
  readonly playbackRate: number;
  readonly loop: boolean;
  readonly priority: number;
  readonly maxPerKey: number;
  readonly spatial: {
    readonly entity: Entity | null;
    readonly position: Readonly<Vec3> | null;
    readonly refDistance: number;
    readonly maxDistance: number;
    readonly rolloff: number;
  } | null;
  readonly reverbSendDb: number;
  readonly duckMusicDb: number;
  readonly delayS: number;
  readonly fadeInS: number;
  readonly caption: {
    readonly text: string;
    readonly speaker: string | null;
    readonly kind: "speech" | "sound";
  } | null;
  readonly indicate: boolean;
}

/** What the runtime core offers the sound sources. */
export interface AudioRuntimeCore {
  readonly context: BaseAudioContext;
  readonly mixer: MixerNodes;
  /** Since M24 (§3.4): counts SFX Variant renders in flight (`sfx-renders`); optional in tests. */
  readonly sfxRenders?: CountedQueue;
  readonly log: Logger;
  /** Current time on the audio clock, s. */
  now(): number;
  /** Starts a pool voice from a buffer; the shared path of every sound (§6). */
  playBuffer(buffer: AudioBuffer, request: ResolvedPlay): SoundId;
  /** Starts a reserved-channel loop on the ambience bus. */
  playBed(buffer: AudioBuffer, volumeDb: number): BedChannel;
  /** Resolves and plays a Sound Reference like `game.audio.play` (ambience emitters, impacts). */
  playRef(
    sound: string,
    request: Partial<ResolvedPlay> & { readonly variation?: SfxVariation },
  ): SoundId;
  /**
   * Loads and decodes an `audio` Asset's buffer (Ambience Beds that name `audio.*`); rejects when
   * the Asset is unknown or cannot be decoded.
   */
  loadBuffer(sound: string): Promise<AudioBuffer>;
  /** Listener pose of this Frame (World Position, forward). */
  readonly listener: ListenerPose;
  /** Resolved Audio Feel (§13). */
  readonly feel: ResolvedAudioFeel;
  /** Emits a caption cue for a voice (§14.1). */
  emitCaption(cue: CaptionCue): void;
}

/** `game.audio.sfx` (§9.4). */
export interface SfxApi {
  /** Defines or replaces a Game SFX Preset (validated, TAE7950); invalidates its cached variants. */
  define(preset: SfxPreset): void;
  get(name: string): SfxPreset | null;
  names(): readonly string[];
  /** Renders one variant through the offline worklet path (or the fallback). */
  render(
    name: string,
    options?: {
      readonly seed?: number;
      readonly variation?: SfxVariation;
      readonly sampleRate?: number;
    },
  ): Promise<Float32Array>;
}

/** `game.audio.synth` (§9.5). */
export interface SynthApi {
  /** Plays a preset on the live worklet node (no pool slot, no panner); 0 before running. */
  play(
    preset: string,
    options?: {
      readonly seed?: number;
      readonly gainDb?: number;
      readonly bus?: PlayBusName;
      readonly variation?: SfxVariation;
    },
  ): number;
  /** False on the fallback path. */
  readonly available: boolean;
}

/** A physics `contactImpact` event, structurally (audio does not import physics). */
export interface ContactImpactEvent {
  readonly a: Entity;
  readonly b: Entity;
  /** Total contact force magnitude of the pair this step, N. */
  readonly force: number;
  readonly direction: Readonly<Vec3>;
}

/** Body facts the engine glue supplies for impacts (audio reads no physics or render Component). */
export interface ImpactBodyInfo {
  /** The Entity's `mesh.family` Material Family, or null without a mesh. */
  familyOf(entity: Entity): string | null;
  /** True when the Entity's rigid body is dynamic. */
  isDynamic(entity: Entity): boolean;
}

/** What the sound sources provide the runtime core. */
export interface SoundSources {
  /** Buffer for an SFX Preset variant (rendering and caching). */
  sfxBuffer(
    name: string,
    variant: number,
    variation: SfxVariation | undefined,
  ): AudioBuffer | Promise<AudioBuffer>;
  readonly sfx: SfxApi;
  readonly synth: SynthApi;
  /** Called once the live context runs (creates the live synth node). */
  start(): Promise<void>;
  /** Per-Frame update of reverb zones and ambience (preRender, after the listener pose). */
  updateZones(world: World): void;
  /** postTick impact handling. */
  handleImpacts(world: World, events: readonly ContactImpactEvent[], bodies: ImpactBodyInfo): void;
  /** Active reverb preset name ("feel" outside zones). */
  readonly reverbName: string;
  /** Number of cached SFX variants. */
  readonly cachedVariants: number;
  /** True while SFX Variants render through the offline AudioWorklet (false on the fallback). */
  readonly sfxWorklet: boolean;
  dispose(): void;
}

/** Options the core passes when it creates the sound sources. */
export interface SoundSourcesOptions {
  /** Game SFX Presets from `AudioOptions.sfxPresets` and the Project Definition. */
  readonly sfxPresets: readonly SfxPreset[];
  /** False forces the main-thread SFX render. */
  readonly synthWorklet: boolean;
  /** What Music Zones drive (M15 §15.3); absent = Music Zones do nothing. */
  readonly music?: MusicZoneTarget;
}

/**
 * What Music Zones drive (M15 contract §10, §15.3); the runtime's music object implements it.
 * Seam between stream B1 (music runtime) and B2 (Music Zones).
 */
export interface MusicZoneTarget {
  playStyle(style?: string, options?: MusicStyleOptions): void;
  playMidi(midi: string, options?: MidiPlayOptions): void;
  play(track: SoundRef, options?: MusicPlayOptions): void;
  playScore(score: string, options?: MusicScoreOptions): void;
  stop(options?: { readonly fadeS?: number }): void;
  intensity: number;
  /** Re-plays the request the Game made last through the API (or stops when there was none). */
  resumeGameMusic(): void;
}

/** Factory of the sound sources (`createSoundSources` in `src/sources/sound_sources.ts`). */
export type CreateSoundSources = (
  core: AudioRuntimeCore,
  options: SoundSourcesOptions,
) => SoundSources;
