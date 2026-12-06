/**
 * The `settings` Data Document (CORE-18, M05 contract §13.1, ADR 0053): the Player's Local
 * Settings (locale, UI Theme, Quality Preset, Binding overrides, accessibility, Game values),
 * stored canonical in `localStorage` and migrated like every M04 document.
 *
 * `locale` and `quality` are optional (absent = follow the browser / the Game): core field schemas
 * have no null, and the defaults omit both keys.
 *
 * Format 2 (M14 contract §15) adds `audio` (volumes per Bus, mono) and the subtitle, caption and
 * sound cue settings of `accessibility`; format 3 (M16 contract §17.4) adds
 * `graphics.resolutionScale`. Older documents migrate (`settings_migrations.ts`).
 *
 * @module
 */

import { defineDocumentFormat, type DocumentFormat } from "@toyart/assets";
import { BUS_NAMES, type BusName } from "@toyart/audio";
import { field } from "@toyart/core";
import { SETTINGS_MIGRATIONS } from "./settings_migrations.ts";

/** The mixer Buses whose volume the settings hold: the `BUS_NAMES` of `@toyart/audio` (M14 §5.1). */
export const SETTINGS_BUS_NAMES: readonly BusName[] = BUS_NAMES;

/** One Bus of `audio.volumes` (a `BusName` of `@toyart/audio`). */
export type SettingsBusName = BusName;

/** The subtitle text sizes (1.0, 1.35 and 1.75 × the body font size). */
export const SUBTITLE_SIZES = ["small", "medium", "large"] as const;

/** One subtitle text size. */
export type SubtitleSize = typeof SUBTITLE_SIZES[number];

/** Lowest `graphics.resolutionScale` (M16 §17.4). */
export const SETTINGS_RESOLUTION_SCALE_MIN = 0.5;
/** Highest `graphics.resolutionScale` (the default). */
export const SETTINGS_RESOLUTION_SCALE_MAX = 1;
/** `graphics.resolutionScale` values are multiples of this step. */
export const SETTINGS_RESOLUTION_SCALE_STEP = 0.05;

/** The Player's Local Settings (v3). */
export interface SettingsDocument {
  readonly type: "settings";
  readonly formatVersion: 3;
  /**
   * Requested locale. **Absent** = follow the browser / project default (core field schemas have no
   * null: `field.optional(field.string(...))`, and the defaults omit the key).
   */
  readonly locale?: string;
  /** "style" (follow the evaluated Style Vector) or a Style Preset name. */
  readonly theme: string;
  /**
   * The Player's Quality Preset choice, or "auto" (REN-23 autoQuality). **Absent** = the Player has
   * not chosen: the Game's `createGame({ quality })` (or the engine default) applies.
   */
  readonly quality?: "auto" | "low" | "medium" | "high";
  readonly input: {
    /** Binding overrides as canonical Binding strings (input.bindings.overrides()). */
    readonly bindings: Readonly<Record<string, readonly string[]>>;
    /** Last applied Binding Preset. */
    readonly preset: string;
    readonly gamepadGlyphs: "position" | "numbered";
    /** Haptics intensity 0..1. */
    readonly hapticsIntensity: number;
  };
  readonly accessibility: {
    /** "system" follows prefers-reduced-motion. */
    readonly reduceMotion: "system" | "on" | "off";
    /** Readable font plus wider letter spacing and +2 px minimum text (§6.1). */
    readonly readableFont: boolean;
    /** Camera shake scale 0..1 (renderer.shakeScale). */
    readonly cameraShake: number;
    /** Show speech lines (subtitles). Default true. */
    readonly subtitles: boolean;
    /** Show sound captions. Default false. */
    readonly captions: boolean;
    /** Subtitle text size. Default "medium". */
    readonly subtitleSize: SubtitleSize;
    /** Opacity 0..1 of the plate behind subtitle lines. Default 0.6. */
    readonly subtitleBackground: number;
    /** Sound Cue Indicators: arrows toward important spatial sounds. Default false. */
    readonly soundCues: boolean;
  };
  /** Audio (M14 §15). */
  readonly audio: {
    /** Linear volume 0..1 per Bus (master included); default 1 each, except music 0.8. */
    readonly volumes: Readonly<Record<SettingsBusName, number>>;
    /** Down-mix everything to mono. Default false. */
    readonly mono: boolean;
  };
  /** Graphics (M16 §17.4). */
  readonly graphics: {
    /**
     * Multiplies the device pixel ratio after the Quality Preset's cap (`renderer.resolutionScale`):
     * 0.5–1 in multiples of 0.05. Default 1.
     */
    readonly resolutionScale: number;
  };
  /** Game-owned values (strings; parse your own). Keys: ^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9-]+)*$ */
  readonly game: Readonly<Record<string, string>>;
}

/** True when `value` is a multiple of {@link SETTINGS_RESOLUTION_SCALE_STEP} (within 1e-9). */
export function isResolutionScaleStep(value: number): boolean {
  const steps = value / SETTINGS_RESOLUTION_SCALE_STEP;
  return Math.abs(steps - Math.round(steps)) < 1e-9;
}

/** Keys of `game` values. */
export const SETTINGS_GAME_KEY: RegExp = /^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9-]+)*$/;
/** Locales (the String Table BCP 47 subset). */
export const SETTINGS_LOCALE: RegExp = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$/;
/** `theme` values: "style" or a Style Preset id. */
const THEME_NAME = /^[A-Za-z][A-Za-z0-9._/-]*$/;

/** The defaults (no `locale`, no `quality`). */
export const DEFAULT_SETTINGS: Readonly<SettingsDocument> = Object.freeze(
  {
    type: "settings",
    formatVersion: 3,
    theme: "style",
    input: Object.freeze({
      bindings: Object.freeze({}),
      preset: "default",
      gamepadGlyphs: "position",
      hapticsIntensity: 1,
    }),
    accessibility: Object.freeze({
      reduceMotion: "system",
      readableFont: false,
      cameraShake: 1,
      subtitles: true,
      captions: false,
      subtitleSize: "medium",
      subtitleBackground: 0.6,
      soundCues: false,
    }),
    audio: Object.freeze({
      volumes: Object.freeze({ master: 1, music: 0.8, sfx: 1, ui: 1, ambience: 1, voice: 1 }),
      mono: false,
    }),
    graphics: Object.freeze({ resolutionScale: 1 }),
    game: Object.freeze({}),
  } as const,
);

/**
 * type "settings", formatVersion 3, no assetType (never an Asset), fileSuffix ".settings.json"
 * (nominal: `DocumentFormat.fileSuffix` is required; the format is not registered in
 * `assets.formats`, so the content plugin and the importer never look for that suffix). Its JSON
 * Schema shows `locale` and `quality` as optional properties.
 */
export const settingsFormat: DocumentFormat<SettingsDocument> = defineDocumentFormat<
  SettingsDocument
>({
  type: "settings",
  formatVersion: 3,
  doc:
    "The Player's Local Settings: locale, UI Theme, Quality Preset, Binding overrides, accessibility, audio, graphics and Game values (CORE-18).",
  fileSuffix: ".settings.json",
  fields: {
    locale: field.optional(
      field.string({ maxLength: 35, doc: "Requested locale; absent = follow the browser." }),
    ),
    theme: field.string({
      default: "style",
      maxLength: 64,
      doc: '"style" (follow the Style Vector) or a Style Preset name.',
    }),
    quality: field.optional(
      field.enum(["auto", "low", "medium", "high"], {
        doc: "The Player's Quality Preset; absent = the Game's choice.",
      }),
    ),
    input: field.object({
      bindings: field.record(
        field.list(field.string({ maxLength: 128 }), { maxLength: 16 }),
        { doc: "Binding overrides per target as canonical Binding strings." },
      ),
      preset: field.string({
        default: "default",
        maxLength: 64,
        doc: "Last applied Binding Preset.",
      }),
      gamepadGlyphs: field.enum(["position", "numbered"], {
        doc: "Gamepad face-button Glyph style.",
      }),
      hapticsIntensity: field.number({
        default: 1,
        min: 0,
        max: 1,
        doc: "Haptics intensity 0..1.",
      }),
    }),
    accessibility: field.object({
      reduceMotion: field.enum(["system", "on", "off"], {
        doc: '"system" follows prefers-reduced-motion.',
      }),
      readableFont: field.boolean({
        doc: "Readable font, wider letter spacing, larger minimum text.",
      }),
      cameraShake: field.number({ default: 1, min: 0, max: 1, doc: "Camera shake scale 0..1." }),
      subtitles: field.boolean({ default: true, doc: "Show speech lines (subtitles)." }),
      captions: field.boolean({ doc: "Show sound captions." }),
      subtitleSize: field.enum(SUBTITLE_SIZES, {
        default: "medium",
        doc: "Subtitle text size (1.0, 1.35 or 1.75 x the body font size).",
      }),
      subtitleBackground: field.number({
        default: 0.6,
        min: 0,
        max: 1,
        doc: "Opacity 0..1 of the plate behind subtitle lines.",
      }),
      soundCues: field.boolean({ doc: "Sound Cue Indicators toward important spatial sounds." }),
    }),
    audio: field.object({
      volumes: field.record(
        field.number({ default: 1, min: 0, max: 1, doc: "Linear Bus volume 0..1." }),
        { keys: SETTINGS_BUS_NAMES, doc: "Linear volume 0..1 per Bus (master included)." },
      ),
      mono: field.boolean({ doc: "Down-mix everything to mono." }),
    }, { doc: "Bus volumes and mono (M14 §15)." }),
    graphics: field.object({
      resolutionScale: field.number({
        default: 1,
        min: SETTINGS_RESOLUTION_SCALE_MIN,
        max: SETTINGS_RESOLUTION_SCALE_MAX,
        doc:
          "Multiplier of the device pixel ratio after the Quality Preset's cap, 0.5-1 in steps of 0.05.",
      }),
    }, { doc: "Graphics (M16 §17.4)." }),
    game: field.record(field.string({ maxLength: 2000 }), { doc: "Game-owned string values." }),
  },
  migrations: SETTINGS_MIGRATIONS,
  validate(body, _ctx, problems) {
    if (body.locale !== undefined && !SETTINGS_LOCALE.test(body.locale)) {
      problems.push({ path: "locale", message: 'expected a BCP 47 subset locale ("de", "de-AT")' });
    }
    if (!THEME_NAME.test(body.theme)) {
      problems.push({ path: "theme", message: '"style" or a Style Preset name' });
    }
    if (!isResolutionScaleStep(body.graphics.resolutionScale)) {
      problems.push({
        path: "graphics.resolutionScale",
        message: `a multiple of ${SETTINGS_RESOLUTION_SCALE_STEP}`,
      });
    }
    for (const key of Object.keys(body.game)) {
      if (!SETTINGS_GAME_KEY.test(key)) {
        problems.push({ path: `game.${key}`, message: `keys match ${SETTINGS_GAME_KEY.source}` });
      }
    }
  },
});
