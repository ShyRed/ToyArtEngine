/**
 * Quality and Audio Feel glue (M14 contract §7.3, §13, §16.3): the renderer's Quality Preset maps
 * to the audio runtime's voice cap and panning model, and the resolved Style Preset's Audio Feel
 * reaches the runtime when style changes, throttled while a blend runs (never per play; see
 * {@link FeelGlue}).
 *
 * The runtime applies a level as: `low` → `min(maxVoices, MAX_VOICES_LOW)` voices and equal-power
 * panning, `medium` → `maxVoices` and equal-power, `high` → `maxVoices` and HRTF
 * (`AudioRuntimeHandle.setQuality`). Both glues call the `audio` Resource only on a change; the
 * Resource keeps the last value until the runtime exists.
 *
 * @module
 */

import type { AudioQualityLevel, ResolvedAudioFeel } from "@toyart/audio";
import type { QualityLevel } from "@toyart/render";
import { styleChannel, type StyleState } from "@toyart/style";
import type { ListenerMode } from "./audio_listener_glue.ts";

/** The audio Quality level of a render Quality Preset (the same three names). */
export function audioQualityOf(level: QualityLevel): AudioQualityLevel {
  return level;
}

/** What the glues call on the `audio` Resource. */
export interface AudioGlueTarget {
  setQuality(level: AudioQualityLevel): void;
  setFeel(feel: ResolvedAudioFeel): void;
}

/** Follows the renderer's Quality and forwards each change. */
export class QualityGlue {
  #last: QualityLevel | null = null;

  /**
   * Forwards `level` when it differs from the last one forwarded: to the `audio` Resource and,
   * since M18 (§11), to the `audio` Asset loader (`low` loads the lowest-bitrate playable file).
   */
  update(
    level: QualityLevel,
    audio: AudioGlueTarget,
    loader: Pick<AudioGlueTarget, "setQuality"> | null = null,
  ): void {
    if (level === this.#last) return;
    this.#last = level;
    audio.setQuality(audioQualityOf(level));
    loader?.setQuality(audioQualityOf(level));
  }
}

/** The Style Vector channels of the Audio Feel's numbers (and its `listener` weights). */
const FEEL_CHANNELS = [
  "audio.reverb.decayS",
  "audio.reverb.wet",
  "audio.buses.music",
  "audio.buses.sfx",
  "audio.buses.ui",
  "audio.buses.ambience",
  "audio.listener=target",
  "audio.listener=cameraPlane",
  "audio.stereoWidth",
  "audio.sfx.pitchSemitones",
] as const;

/**
 * Frames between two Audio Feel forwards while style keeps changing (a transition, a layer fade,
 * a Style Zone blend): about 100 ms at 60 Hz. Also the quiet Frames after which a change counts
 * as a new one (forwarded at once) and the final value of a blend is forwarded.
 */
export const FEEL_THROTTLE_FRAMES = 6;

/** Counter cap, so the Frame counters stay small integers. */
const COUNTER_CAP = 1 << 20;

/**
 * Follows the resolved Audio Feel. Reading `style.preset` materializes the whole StylePreset, so
 * the glue reads it only to forward: at once for a change after quiet Frames (a `style.set`, a
 * layer push), at most every {@link FEEL_THROTTLE_FRAMES} Frames while style keeps changing and
 * only when one of the Audio Feel's numbers in the Style Vector moved, and once when a blend
 * settles. A feel equal to the last one forwarded is not forwarded again. Allocation-free while a
 * blend leaves the Audio Feel's numbers alone.
 */
export class FeelGlue {
  #offsets: Int32Array | null = null;
  /** The Audio Feel numbers of the last forward, aligned with {@link FEEL_CHANNELS}. */
  readonly #sent = new Float64Array(FEEL_CHANNELS.length);
  #last: ResolvedAudioFeel | null = null;
  #version = -1;
  #forwardedVersion = -1;
  #framesSinceForward = COUNTER_CAP;
  #framesSinceChange = COUNTER_CAP;
  #mode: ListenerMode = "target";

  /** Audio Feel `listener` of the last forwarded feel. */
  get mode(): ListenerMode {
    return this.#mode;
  }

  /** Once per Frame: forwards the Audio Feel per the rules of the class doc. */
  update(style: StyleState, audio: AudioGlueTarget): void {
    if (this.#framesSinceForward < COUNTER_CAP) this.#framesSinceForward++;
    if (this.#framesSinceChange < COUNTER_CAP) this.#framesSinceChange++;
    const version = style.version;
    if (version === this.#version) {
      // A blend settled: forward its final feel once.
      if (
        this.#forwardedVersion !== version && this.#framesSinceChange >= FEEL_THROTTLE_FRAMES
      ) this.#forward(style, audio);
      return;
    }
    this.#version = version;
    const first = this.#forwardedVersion === -1;
    const quietBefore = this.#framesSinceChange > FEEL_THROTTLE_FRAMES;
    // The first read is not a change: a style.set on the next Frame still forwards at once.
    this.#framesSinceChange = first ? COUNTER_CAP : 0;
    if (quietBefore) {
      this.#forward(style, audio);
      return;
    }
    if (this.#framesSinceForward < FEEL_THROTTLE_FRAMES) return;
    if (this.#numbersChanged(style.vector)) this.#forward(style, audio);
  }

  #forward(style: StyleState, audio: AudioGlueTarget): void {
    this.#forwardedVersion = style.version;
    this.#framesSinceForward = 0;
    const numbersChanged = this.#numbersChanged(style.vector);
    const feel = style.preset.audio;
    if (!numbersChanged && this.#last !== null && sameDiscreteFeel(this.#last, feel)) return;
    this.#copyNumbers(style.vector);
    this.#last = feel;
    this.#mode = feel.listener;
    audio.setFeel(feel);
  }

  #channelOffsets(): Int32Array {
    if (this.#offsets === null) {
      this.#offsets = Int32Array.from(FEEL_CHANNELS, (path) => styleChannel(path));
    }
    return this.#offsets;
  }

  #numbersChanged(vector: Readonly<Float64Array>): boolean {
    const offsets = this.#channelOffsets();
    for (let i = 0; i < offsets.length; i++) {
      if (vector[offsets[i]] !== this.#sent[i]) return true;
    }
    return false;
  }

  #copyNumbers(vector: Readonly<Float64Array>): void {
    const offsets = this.#channelOffsets();
    for (let i = 0; i < offsets.length; i++) this.#sent[i] = vector[offsets[i]];
  }
}

/** True when the Audio Feel fields outside the Style Vector (listener, musicStyle, roles) are equal. */
function sameDiscreteFeel(a: ResolvedAudioFeel, b: ResolvedAudioFeel): boolean {
  if (a.listener !== b.listener || a.musicStyle !== b.musicStyle) return false;
  const rolesA = a.sfx.roles;
  const rolesB = b.sfx.roles;
  const keysA = Object.keys(rolesA);
  if (keysA.length !== Object.keys(rolesB).length) return false;
  return keysA.every((key) => rolesA[key] === rolesB[key]);
}
