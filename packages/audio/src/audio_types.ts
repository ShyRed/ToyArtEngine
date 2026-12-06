/**
 * Public audio types (M14 contract §3, §5.1, §6.1, §7.2, §14.1). Seeded before the streams so
 * every part of `@toyart/audio` and the engine glue share one definition.
 *
 * @module
 */

import type { Entity, Vec3 } from "@toyart/core";
import type { SfxVariation } from "@toyart/procgen";

/** Every mixer Bus. */
export const BUS_NAMES = ["master", "music", "sfx", "ui", "ambience", "voice"] as const;
/** A mixer Bus name. */
export type BusName = typeof BUS_NAMES[number];
/** Buses a voice can play on (everything but master). */
export const PLAY_BUS_NAMES = ["music", "sfx", "ui", "ambience", "voice"] as const;
/** A Bus a voice can play on. */
export type PlayBusName = typeof PLAY_BUS_NAMES[number];

/** Where audio is in its lifecycle (ADR 0092). */
export type AudioState = "unavailable" | "locked" | "starting" | "running" | "suspended";

/** A playing voice; 0 means "not played" (locked, refused, unavailable). */
export type SoundId = number;

/** A Sound Reference (ADR 0094): "audio.<name>" | "sfx.<presetName>" | "feel.<role>". */
export type SoundRef = string;

/** Lowers `target` while a voice plays on `trigger`. */
export interface DuckRule {
  readonly trigger: PlayBusName;
  readonly target: PlayBusName;
  /** Positive dB of attenuation while held (6 = −6 dB). */
  readonly amountDb: number;
  readonly attackS: number;
  readonly releaseS: number;
}

/** A named partial mix applied with a fade. */
export interface MixSnapshot {
  readonly buses: Partial<
    Record<BusName, { readonly volumeDb?: number; readonly lowpassHz?: number }>
  >;
}

/** Options of one `play` call (§6.1). */
export interface PlayOptions {
  /** Default: the Asset's `import.audio.bus`, the preset's bus, else "sfx". */
  readonly bus?: PlayBusName;
  /** Added to the sound's own volume. */
  readonly volumeDb?: number;
  /** Playback rate multiplier (1 = original); multiplied with jitter. */
  readonly pitch?: number;
  readonly loop?: boolean;
  /** Follow this Entity's World Position (spatial). */
  readonly entity?: Entity;
  /** A fixed World Position (spatial); ignored when `entity` is set. */
  readonly position?: Readonly<Vec3>;
  /** Default true when `entity` or `position` is set. */
  readonly spatial?: boolean;
  /** 0..255. */
  readonly priority?: number;
  /** Per-sound limit override. */
  readonly maxVoices?: number;
  /** Caption String Table key. */
  readonly caption?: string;
  /** Speaker String Table key. */
  readonly speaker?: string;
  /** Show a sound cue indicator for this voice; default: spatial and captioned. */
  readonly indicate?: boolean;
  readonly delayS?: number;
  readonly reverbSendDb?: number;
  /** Ducks the music bus by this many dB while the voice plays. */
  readonly duckMusicDb?: number;
  /** Variation seed; default from the voice counter through core's PRNG. */
  readonly seed?: number;
  /** SFX only: render variation (Surfaces use it). */
  readonly variation?: SfxVariation;
  /** Fade-in, s (loops). */
  readonly fadeInS?: number;
}

/** Where the Player hears from this Frame. */
export interface ListenerPose {
  /** World Position (float64). */
  readonly position: Readonly<Vec3>;
  /** Unit forward on the horizontal plane (y = 0) in world axes. */
  readonly forward: Readonly<Vec3>;
}

/** A caption event for one voice (§14.1). */
export interface CaptionCue {
  readonly id: SoundId;
  readonly kind: "speech" | "sound";
  /** String Table key. */
  readonly text: string;
  /** String Table key. */
  readonly speaker: string | null;
  /** Voice duration; loops report Infinity; 0 ends a looping cue. */
  readonly durationS: number;
  /** Listener-relative yaw, radians (0 = ahead, +π/2 = right) for spatial voices, else null. */
  readonly yaw: number | null;
  /** Whether a sound cue indicator should follow this voice. */
  readonly indicate: boolean;
}

/** Voices, pool and decode stats for tests and the dev panel. */
export interface AudioStats {
  readonly state: AudioState;
  readonly voices: number;
  readonly maxVoices: number;
  readonly stolen: number;
  readonly refused: number;
  /** One-shots dropped because their sound became ready after the late-play window (§6.1). */
  readonly dropped: number;
  readonly decoded: number;
  readonly sfxVariants: number;
  /**
   * True while SFX Variants render through the offline AudioWorklet; false before the runtime
   * loads, when `synthWorklet` is false, and after the fallback to the main thread (TAE9808).
   */
  readonly sfxWorklet: boolean;
  /** Active reverb preset name. */
  readonly reverb: string;
  readonly snapshot: string | null;
  /** Music counters (M15 §9.2). */
  readonly music: MusicStats;
}

/** Music counters (M15 contract §9.2): what plays and how the note scheduler is doing. */
export interface MusicStats {
  /** What the music plays: nothing, a track (M14) or a Music Score. */
  readonly source: "none" | "track" | "score";
  /** Name of the current Music Score, else null. */
  readonly score: string | null;
  /** Heard Music Section, else null. */
  readonly section: string | null;
  /** Intensity target, 0..1. */
  readonly intensity: number;
  /** Notes sounding now. */
  readonly notes: number;
  /** Notes scheduled in total. */
  readonly scheduled: number;
  /** Notes scheduled after their start time had passed (a lookahead miss). */
  readonly late: number;
  /** Notes skipped: unknown Toy Instrument or Pitch Zone not ready. */
  readonly missed: number;
  /** Notes ended early to free a note slot. */
  readonly stolen: number;
  /** Rendered Pitch Zone and drum piece buffers in the note bank. */
  readonly bankBuffers: number;
}
