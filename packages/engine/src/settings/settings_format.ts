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
 * `graphics.resolutionScale`; format 4 (M18 contract §3) adds `input.touchLayout`, the text scale,
 * colour vision, high contrast, reduced flashing and assist settings of `accessibility`, and
 * `graphics.dynamicResolution` and `graphics.frameRateCap`; format 5 (M22 contract §13.6) adds the
 * menu repeat delay and interval of `accessibility`. Older documents migrate
 * (`settings_migrations.ts`).
 *
 * @module
 */

import { defineDocumentFormat, type DocumentFormat } from "@toyart/assets";
import { BUS_NAMES, type BusName } from "@toyart/audio";
import { field } from "@toyart/core";
import type { TouchLayoutSettings } from "@toyart/input";
import { QUALITY_LEVELS, type QualityLevel } from "@toyart/render";
import { COLOR_VISION_MODES, type ColorVisionMode } from "@toyart/style";
import { FRAME_RATE_CAPS, type FrameRateCap } from "../frame_rate/frame_rate_cap.ts";
import { SETTINGS_MIGRATIONS } from "./settings_migrations.ts";
import {
  checkStep,
  checkTouchLayoutSettings,
  isMultipleOf,
  touchLayoutSettingsField,
} from "./touch_layout_field.ts";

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

/** Lowest `accessibility.textScale` (M18 §3). */
export const SETTINGS_TEXT_SCALE_MIN = 1;
/** Highest `accessibility.textScale`. */
export const SETTINGS_TEXT_SCALE_MAX = 2;
/** `accessibility.textScale` values are multiples of this step. */
export const SETTINGS_TEXT_SCALE_STEP = 0.25;
/** Lowest `accessibility.gameSpeed` (M18 §3; the highest is 1). */
export const SETTINGS_GAME_SPEED_MIN = 0.5;
/** `accessibility.gameSpeed` values are multiples of this step. */
export const SETTINGS_GAME_SPEED_STEP = 0.1;

/** Lowest `accessibility.menuRepeatDelayS` (M22 §13.6). */
export const SETTINGS_MENU_REPEAT_DELAY_MIN_S = 0.25;
/** Highest `accessibility.menuRepeatDelayS`. */
export const SETTINGS_MENU_REPEAT_DELAY_MAX_S = 1;
/** Lowest `accessibility.menuRepeatIntervalS`. */
export const SETTINGS_MENU_REPEAT_INTERVAL_MIN_S = 0.06;
/** Highest `accessibility.menuRepeatIntervalS`. */
export const SETTINGS_MENU_REPEAT_INTERVAL_MAX_S = 0.3;

/** The Player's Local Settings (v5). */
export interface SettingsDocument {
  readonly type: "settings";
  readonly formatVersion: 5;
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
  readonly quality?: "auto" | QualityLevel;
  readonly input: {
    /** Binding overrides as canonical Binding strings (input.bindings.overrides()). */
    readonly bindings: Readonly<Record<string, readonly string[]>>;
    /** Last applied Binding Preset. */
    readonly preset: string;
    readonly gamepadGlyphs: "position" | "numbered";
    /** Haptics intensity 0..1. */
    readonly hapticsIntensity: number;
    /** INP-15: the Player's Touch Layout customisation (M18 §12.4). */
    readonly touchLayout: TouchLayoutSettings;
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
    /** A11Y-03: UI text scale 1–2 in steps of 0.25. Default 1. */
    readonly textScale: number;
    /** A11Y-02: colour vision mode. Default "off". */
    readonly colorVision: ColorVisionMode;
    /** A11Y-08: high-contrast UI Theme and gameplay outlines. Default false. */
    readonly highContrast: boolean;
    /** A11Y-09: halve flash intensity and bloom (the 3-per-second limit is always on). Default false. */
    readonly reduceFlashing: boolean;
    /** A11Y-07: a press toggles the Game's toggle Actions instead of holding them. Default false. */
    readonly holdToToggle: boolean;
    /** A11Y-07: game speed 0.5–1 in steps of 0.1, offline only. Default 1. */
    readonly gameSpeed: number;
    /** A11Y-07: coyote time × 2 and jump buffer × 1.5. Default false. */
    readonly jumpAssist: boolean;
    /** A11Y-07: target assist on every device (always on for touch). Default false. */
    readonly aimAssist: boolean;
    /** UI-22: seconds a menu direction is held before it repeats, 0.25–1. Default 0.4. */
    readonly menuRepeatDelayS: number;
    /** UI-22: seconds between menu repeats while held, 0.06–0.3. Default 0.12. */
    readonly menuRepeatIntervalS: number;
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
    /** REN-24: dynamic resolution below `resolutionScale`. Default true. */
    readonly dynamicResolution: boolean;
    /** REN-31: frame rate cap. Default "auto". */
    readonly frameRateCap: FrameRateCap;
  };
  /** Game-owned values (strings; parse your own). Keys: ^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9-]+)*$ */
  readonly game: Readonly<Record<string, string>>;
}

/** True when `value` is a multiple of {@link SETTINGS_RESOLUTION_SCALE_STEP} (within 1e-9). */
export function isResolutionScaleStep(value: number): boolean {
  return isMultipleOf(value, SETTINGS_RESOLUTION_SCALE_STEP);
}

/** Keys of `game` values. */
export const SETTINGS_GAME_KEY: RegExp = /^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9-]+)*$/;
/** Locales (the String Table BCP 47 subset). */
export const SETTINGS_LOCALE: RegExp = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$/;
/** `theme` values: "style" or a Style Preset id. */
const THEME_NAME = /^[A-Za-z][A-Za-z0-9._/-]*$/;

/** The defaults (no `locale`, no `quality`). */
export const DEFAULT_SETTINGS: Readonly<SettingsDocument> = /* @__PURE__ */ Object.freeze(
  {
    type: "settings",
    formatVersion: 5,
    theme: "style",
    input: Object.freeze({
      bindings: Object.freeze({}),
      preset: "default",
      gamepadGlyphs: "position",
      hapticsIntensity: 1,
      touchLayout: Object.freeze({
        mirrored: false,
        scale: 1,
        opacity: 0.7,
        controls: Object.freeze({}),
      }),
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
      textScale: 1,
      colorVision: "off",
      highContrast: false,
      reduceFlashing: false,
      holdToToggle: false,
      gameSpeed: 1,
      jumpAssist: false,
      aimAssist: false,
      menuRepeatDelayS: 0.4,
      menuRepeatIntervalS: 0.12,
    }),
    audio: Object.freeze({
      volumes: Object.freeze({ master: 1, music: 0.8, sfx: 1, ui: 1, ambience: 1, voice: 1 }),
      mono: false,
    }),
    graphics: Object.freeze({
      resolutionScale: 1,
      dynamicResolution: true,
      frameRateCap: "auto",
    }),
    game: Object.freeze({}),
  } as const,
);

/**
 * type "settings", formatVersion 5, no assetType (never an Asset), fileSuffix ".settings.json"
 * (nominal: `DocumentFormat.fileSuffix` is required; the format is not registered in
 * `assets.formats`, so the content plugin and the importer never look for that suffix). Its JSON
 * Schema shows `locale` and `quality` as optional properties.
 */
export const settingsFormat: DocumentFormat<SettingsDocument> = defineDocumentFormat<
  SettingsDocument
>({
  type: "settings",
  formatVersion: 5,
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
      field.enum(["auto", ...QUALITY_LEVELS] as const, {
        doc:
          "The Player's Quality Preset; absent = the Game's choice. Since M21 also ultra (the enum only widens; still format 4).",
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
      touchLayout: touchLayoutSettingsField,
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
      textScale: field.number({
        default: 1,
        min: SETTINGS_TEXT_SCALE_MIN,
        max: SETTINGS_TEXT_SCALE_MAX,
        doc: "UI text scale 1-2 in steps of 0.25.",
      }),
      colorVision: field.enum(
        COLOR_VISION_MODES as readonly [ColorVisionMode, ...ColorVisionMode[]],
        { doc: "Colour Vision Mode of the signal colours." },
      ),
      highContrast: field.boolean({ doc: "High-contrast UI Theme and gameplay outlines." }),
      reduceFlashing: field.boolean({ doc: "Halve flash intensity and bloom." }),
      holdToToggle: field.boolean({ doc: "A press toggles the Game's toggle Actions." }),
      gameSpeed: field.number({
        default: 1,
        min: SETTINGS_GAME_SPEED_MIN,
        max: 1,
        doc: "Game speed 0.5-1 in steps of 0.1, offline only.",
      }),
      jumpAssist: field.boolean({ doc: "Coyote time x 2 and jump buffer x 1.5." }),
      aimAssist: field.boolean({ doc: "Target assist on every device." }),
      menuRepeatDelayS: field.number({
        default: 0.4,
        min: SETTINGS_MENU_REPEAT_DELAY_MIN_S,
        max: SETTINGS_MENU_REPEAT_DELAY_MAX_S,
        doc: "Seconds a menu direction is held before it repeats, 0.25-1.",
      }),
      menuRepeatIntervalS: field.number({
        default: 0.12,
        min: SETTINGS_MENU_REPEAT_INTERVAL_MIN_S,
        max: SETTINGS_MENU_REPEAT_INTERVAL_MAX_S,
        doc: "Seconds between menu repeats while held, 0.06-0.3.",
      }),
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
      dynamicResolution: field.boolean({
        default: true,
        doc: "Dynamic resolution below resolutionScale.",
      }),
      frameRateCap: field.enum(FRAME_RATE_CAPS as readonly [FrameRateCap, ...FrameRateCap[]], {
        doc: "Frame rate cap.",
      }),
    }, { doc: "Graphics (M16 §17.4, M18 §3)." }),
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
    const { accessibility, graphics } = body;
    checkStep(
      problems,
      "graphics.resolutionScale",
      graphics.resolutionScale,
      SETTINGS_RESOLUTION_SCALE_STEP,
    );
    checkStep(
      problems,
      "accessibility.textScale",
      accessibility.textScale,
      SETTINGS_TEXT_SCALE_STEP,
    );
    checkStep(
      problems,
      "accessibility.gameSpeed",
      accessibility.gameSpeed,
      SETTINGS_GAME_SPEED_STEP,
    );
    checkTouchLayoutSettings(body.input.touchLayout, problems);
    for (const key of Object.keys(body.game)) {
      if (!SETTINGS_GAME_KEY.test(key)) {
        problems.push({ path: `game.${key}`, message: `keys match ${SETTINGS_GAME_KEY.source}` });
      }
    }
  },
});
