/**
 * Applying the M14 settings (contract §15): Bus volumes and mono to the audio target, the
 * subtitle and caption options and the Sound Cue Indicator switch to the caption target. Both
 * targets are optional seams of `SettingsTarget`; the engine's audio glue provides them (§16.3).
 * A Game without them (headless, audio disabled) applies nothing for these fields.
 *
 * Internal module of the applier (`apply_settings.ts`): like every field, these are applied at
 * attach (`applyAll`) and afterwards only when their value changed (`applyChanges`).
 *
 * @module
 */

import type { SubtitleOptions } from "@toyart/ui";
import type { FieldApplier } from "./settings_field_applier.ts";
import {
  DEFAULT_SETTINGS,
  type SettingsBusName,
  type SettingsDocument,
} from "./settings_format.ts";

/** What the audio settings are applied to (the mixer's settings stage, M14 §5, §15). */
export interface SettingsAudioTarget {
  /** Linear Bus volumes 0..1 and the master mono stage. */
  applySettings(settings: {
    readonly volumes: Readonly<Record<SettingsBusName, number>>;
    readonly mono: boolean;
  }): void;
}

/** What the subtitle, caption and sound cue settings are applied to (`ui.subtitles`, `ui.soundCues`). */
export interface SettingsCaptionsTarget {
  /** Size, plate opacity and which lines show (`accessibility.subtitles` = speech, `captions` = sounds). */
  configureSubtitles(options: SubtitleOptions): void;
  /** Turns the Sound Cue Indicators on or off (`accessibility.soundCues`). */
  setSoundCues(enabled: boolean): void;
}

/** The settings targets this module applies to (members of `SettingsTarget`). */
export interface AudioSettingsTargets {
  readonly audio?: SettingsAudioTarget;
  readonly captions?: SettingsCaptionsTarget;
}

/** The subtitle options of a settings document. */
export function subtitleOptionsOf(document: Readonly<SettingsDocument>): SubtitleOptions {
  const accessibility = document.accessibility;
  return {
    size: accessibility.subtitleSize,
    background: accessibility.subtitleBackground,
    speech: accessibility.subtitles,
    sounds: accessibility.captions,
  };
}

/** The field appliers of the M14 settings (none for a target the Game does not provide). */
export function audioFieldAppliers(targets: AudioSettingsTargets): FieldApplier[] {
  const fields: FieldApplier[] = [];
  const { audio, captions } = targets;
  if (audio !== undefined) {
    fields.push({
      field: "audio",
      read: (document) => document.audio,
      apply: (value) => audio.applySettings(value as SettingsDocument["audio"]),
      reset: { audio: DEFAULT_SETTINGS.audio },
    });
  }
  if (captions !== undefined) {
    const defaults = DEFAULT_SETTINGS.accessibility;
    fields.push({
      field: "accessibility.subtitles",
      read: subtitleOptionsOf,
      apply: (value) => captions.configureSubtitles(value as SubtitleOptions),
      reset: {
        accessibility: {
          subtitles: defaults.subtitles,
          captions: defaults.captions,
          subtitleSize: defaults.subtitleSize,
          subtitleBackground: defaults.subtitleBackground,
        },
      },
    }, {
      field: "accessibility.soundCues",
      read: (document) => document.accessibility.soundCues,
      apply: (value) => captions.setSoundCues(value as boolean),
      reset: { accessibility: { soundCues: defaults.soundCues } },
    });
  }
  return fields;
}
