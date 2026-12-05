/**
 * TUNED audio constants (M14 contract §5–§8). Every number the mixer, the voice pool, spatial
 * audio and music rely on lives here under one name, so tuning never hunts through code.
 *
 * @module
 */

import type { DuckRule, MixSnapshot, PlayBusName } from "./audio_types.ts";

/** Voice pool size (§6.2). */
export const MAX_VOICES = 32;
/** Voice pool size on Quality `low` (§6.2). */
export const MAX_VOICES_LOW = 16;
/** Default per-sound voice limit of Assets (§6.2). */
export const DEFAULT_SOUND_MAX_VOICES = 8;
/** Default per-sound voice limit of SFX Presets (§6.2). */
export const DEFAULT_SFX_MAX_VOICES = 4;
/** Fade of a stolen voice, s (§6.3). */
export const STEAL_FADE_S = 0.01;
/** Default fade when `stop` is called without one, s. */
export const DEFAULT_STOP_FADE_S = 0.02;
/** Fade of an `audioSource` voice whose Entity or Component went away, s (§7.1). */
export const SOURCE_STOP_FADE_S = 0.2;
/** A one-shot whose sound becomes ready later than this after the request is dropped, s (§6.1). */
export const LATE_PLAY_WINDOW_S = 0.25;

/**
 * Slots a SoundId can address: `SoundId = slot + generation × SOUND_ID_SLOTS` (6 bits of slot,
 * §6.1). The last slot is reserved for ids the facade hands out before the runtime loads, so the
 * pool holds at most `SOUND_ID_SLOTS - 1` voices.
 */
export const SOUND_ID_SLOTS = 64;
/** The slot of facade-pending SoundIds (loops requested before the runtime loaded). */
export const PENDING_SOUND_SLOT = SOUND_ID_SLOTS - 1;
/** Largest voice pool `AudioOptions.maxVoices` accepts. */
export const MAX_VOICES_LIMIT = SOUND_ID_SLOTS - 1;
/** SoundId generations wrap after this many (26 bits, §6.1). */
export const SOUND_ID_GENERATIONS = 2 ** 26;

/** Default voice priority per Bus (§6.2, `BUS_DEFAULT_PRIORITY`). */
export const BUS_DEFAULT_PRIORITY: Readonly<Record<PlayBusName, number>> = Object.freeze({
  voice: 200,
  ui: 160,
  sfx: 128,
  ambience: 64,
  music: 128,
});

/** Mixer changes ramp over this many seconds (`setTargetAtTime`, §5.2). */
export const MIX_RAMP_S = 0.05;
/** An open bus low-pass, Hz (§5.2). */
export const LOWPASS_OPEN_HZ = 22000;
/** Default fade of `setSnapshot`, s (§5.4). */
export const SNAPSHOT_FADE_S = 0.3;

/** Master limiter (`DynamicsCompressorNode`) settings (§5.2). */
export const LIMITER = Object.freeze({
  thresholdDb: -3,
  knee: 2,
  ratio: 12,
  attackS: 0.003,
  releaseS: 0.12,
});

/** Default settings volume per Bus, linear 0..1 (§15). */
export const DEFAULT_BUS_VOLUMES = Object.freeze({
  master: 1,
  music: 0.8,
  sfx: 1,
  ui: 1,
  ambience: 1,
  voice: 1,
});

/** Default ducking: `voice` ducks `music` by 6 dB (§5.3, ADR 0095). */
export const DEFAULT_DUCK_RULES: readonly DuckRule[] = Object.freeze([
  Object.freeze({ trigger: "voice", target: "music", amountDb: 6, attackS: 0.05, releaseS: 0.4 }),
]);
/** Attack of a per-play `duckMusicDb` duck, s (§5.3). */
export const PLAY_DUCK_ATTACK_S = 0.02;
/** Release of a per-play `duckMusicDb` duck, s (§5.3). */
export const PLAY_DUCK_RELEASE_S = 0.3;

/** The shipped Mix Snapshots (§5.4). */
export const SHIPPED_SNAPSHOTS: Readonly<Record<string, MixSnapshot>> = Object.freeze({
  pause: {
    buses: {
      music: { volumeDb: -6 },
      sfx: { volumeDb: -12, lowpassHz: 1200 },
      ambience: { volumeDb: -12, lowpassHz: 1200 },
    },
  },
  underwater: {
    buses: {
      sfx: { lowpassHz: 700 },
      ambience: { lowpassHz: 700 },
      voice: { lowpassHz: 700 },
      music: { volumeDb: -3, lowpassHz: 1500 },
    },
  },
});

/** Panner defaults (§7.3). */
export const PANNER_DEFAULTS = Object.freeze({
  distanceModel: "inverse" as DistanceModelType,
  refDistance: 2,
  maxDistance: 30,
  rolloffFactor: 1,
});
/** Spatial voices update only when the source or listener moved more than this, m (§7.3). */
export const SPATIAL_EPSILON_M = 0.01;

/** Default music crossfade, s (§8). */
export const MUSIC_FADE_S = 1.5;
/** Points of the preallocated equal-power crossfade curves (§8). */
export const CROSSFADE_CURVE_POINTS = 64;
/** Default beats per bar of music without `beatsPerBar` (§4.2). */
export const DEFAULT_BEATS_PER_BAR = 4;
/** SFX variants cached per preset and variation; a play picks `seed % SFX_VARIANTS` (§9.4). */
export const SFX_VARIANTS = 4;

/** Reverb send level per Bus (§5.6, `BUS_REVERB_SEND`): a voice's send gain before its own dB. */
export const BUS_REVERB_SEND: Readonly<Record<PlayBusName, number>> = Object.freeze({
  sfx: 1,
  voice: 0.6,
  ambience: 0.5,
  ui: 0.3,
  music: 0,
});
