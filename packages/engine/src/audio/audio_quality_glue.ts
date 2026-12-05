/**
 * Quality and Audio Feel glue (M14 contract §7.3, §13, §16.3): the renderer's Quality Preset maps
 * to the audio runtime's voice cap and panning model, and the resolved Style Preset's Audio Feel
 * reaches the runtime whenever style's version changes (never per play).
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
import type { StyleState } from "@toyart/style";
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

  /** Forwards `level` when it differs from the last one forwarded. */
  update(level: QualityLevel, audio: AudioGlueTarget): void {
    if (level === this.#last) return;
    this.#last = level;
    audio.setQuality(audioQualityOf(level));
  }
}

/** Follows the resolved Audio Feel through style's version counter. */
export class FeelGlue {
  #version = -1;
  #mode: ListenerMode = "target";

  /** Audio Feel `listener` of the last forwarded feel. */
  get mode(): ListenerMode {
    return this.#mode;
  }

  /**
   * Forwards `style.preset.audio` when `style.version` changed since the last call (reading the
   * preset materializes it, so it happens only then).
   */
  update(style: StyleState, audio: AudioGlueTarget): void {
    if (style.version === this.#version) return;
    this.#version = style.version;
    const feel = style.preset.audio;
    this.#mode = feel.listener;
    audio.setFeel(feel);
  }
}
