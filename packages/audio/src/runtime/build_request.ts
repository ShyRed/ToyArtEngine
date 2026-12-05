/**
 * From a sound's defaults and the play options to a {@link ResolvedPlay} (M14 contract §6.1,
 * §6.2, §6.3, §14.1), pure. Defaults come from the Asset's `import.audio` settings or the SFX
 * Preset; the options override them; jitter varies volume and rate per play.
 *
 * @module
 */

import { BUS_DEFAULT_PRIORITY, PANNER_DEFAULTS } from "../audio_constants.ts";
import type { PlayBusName, PlayOptions } from "../audio_types.ts";
import type { PlayJitter } from "../voices/jitter.ts";
import type { ResolvedPlay } from "./runtime_types.ts";

/** What a sound brings to a play before the options. */
export interface SoundDefaults {
  /** Asset ID or "sfx.<name>". */
  readonly key: string;
  readonly bus?: PlayBusName;
  readonly loop?: boolean;
  readonly volumeDb: number;
  readonly pitchJitter: number;
  readonly volumeJitterDb: number;
  readonly maxVoices: number;
  readonly priority?: number;
  readonly reverbSendDb: number;
  readonly caption?: string;
  readonly speaker?: string;
  readonly captionKind?: "speech" | "sound";
  /** Playback-rate factor of the Audio Feel `sfx.pitchSemitones` (SFX Presets only; else 1). */
  readonly feelRate: number;
}

/** A resolved play plus the option parts `setVolume`/`setPitch` replace later. */
export interface BuiltRequest {
  readonly request: ResolvedPlay;
  /** The `volumeDb` option (part of `request.volumeDb`). */
  readonly optionDb: number;
  /** The `pitch` option (factor of `request.playbackRate`). */
  readonly optionPitch: number;
}

/** A finite number or the fallback. */
function finite(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

/** An integer priority clamped to 0..255. */
function priorityOf(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)));
}

/** Builds the request of one play. */
export function buildRequest(
  defaults: SoundDefaults,
  options: PlayOptions,
  jitter: PlayJitter,
): BuiltRequest {
  const bus = options.bus ?? defaults.bus ?? "sfx";
  const optionDb = finite(options.volumeDb, 0);
  const optionPitch = Math.max(0.01, finite(options.pitch, 1));
  const where = options.entity !== undefined || options.position !== undefined;
  const spatial = where && options.spatial !== false
    ? {
      entity: options.entity ?? null,
      position: options.entity !== undefined ? null : options.position ?? null,
      refDistance: PANNER_DEFAULTS.refDistance,
      maxDistance: PANNER_DEFAULTS.maxDistance,
      rolloff: PANNER_DEFAULTS.rolloffFactor,
    }
    : null;
  const text = options.caption ?? defaults.caption;
  const caption = text !== undefined && text !== ""
    ? {
      text,
      speaker: options.speaker ?? defaults.speaker ?? null,
      kind: defaults.captionKind ?? (bus === "voice" ? "speech" as const : "sound" as const),
    }
    : null;
  const request: ResolvedPlay = {
    key: defaults.key,
    bus,
    volumeDb: defaults.volumeDb + jitter.volumeDb + optionDb,
    playbackRate: optionPitch * jitter.rateFactor * defaults.feelRate,
    loop: options.loop ?? defaults.loop ?? false,
    priority: priorityOf(finite(options.priority, defaults.priority ?? BUS_DEFAULT_PRIORITY[bus])),
    maxPerKey: Math.max(1, Math.round(finite(options.maxVoices, defaults.maxVoices))),
    spatial,
    reverbSendDb: finite(options.reverbSendDb, defaults.reverbSendDb),
    duckMusicDb: Math.max(0, finite(options.duckMusicDb, 0)),
    delayS: Math.max(0, finite(options.delayS, 0)),
    fadeInS: Math.max(0, finite(options.fadeInS, 0)),
    caption,
    indicate: options.indicate ?? (spatial !== null && caption !== null),
  };
  return { request, optionDb, optionPitch };
}
