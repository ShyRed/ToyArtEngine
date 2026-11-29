/**
 * The `settings` Data Document (CORE-18, M05 contract §13.1, ADR 0053): the Player's Local
 * Settings (locale, UI Theme, Quality Preset, Binding overrides, accessibility, Game values),
 * stored canonical in `localStorage` and migrated like every M04 document.
 *
 * `locale` and `quality` are optional (absent = follow the browser / the Game): core field schemas
 * have no null, and the defaults omit both keys.
 *
 * @module
 */

import { defineDocumentFormat, type DocumentFormat } from "@toyart/assets";
import { field } from "@toyart/core";

/** The Player's Local Settings (v1). */
export interface SettingsDocument {
  readonly type: "settings";
  readonly formatVersion: 1;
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
  };
  /** Game-owned values (strings; parse your own). Keys: ^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9-]+)*$ */
  readonly game: Readonly<Record<string, string>>;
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
    formatVersion: 1,
    theme: "style",
    input: Object.freeze({
      bindings: Object.freeze({}),
      preset: "default",
      gamepadGlyphs: "position",
      hapticsIntensity: 1,
    }),
    accessibility: Object.freeze({ reduceMotion: "system", readableFont: false, cameraShake: 1 }),
    game: Object.freeze({}),
  } as const,
);

/**
 * type "settings", formatVersion 1, no assetType (never an Asset), fileSuffix ".settings.json"
 * (nominal: `DocumentFormat.fileSuffix` is required; the format is not registered in
 * `assets.formats`, so the content plugin and the importer never look for that suffix). Its JSON
 * Schema shows `locale` and `quality` as optional properties.
 */
export const settingsFormat: DocumentFormat<SettingsDocument> = defineDocumentFormat<
  SettingsDocument
>({
  type: "settings",
  formatVersion: 1,
  doc:
    "The Player's Local Settings: locale, UI Theme, Quality Preset, Binding overrides, accessibility and Game values (CORE-18).",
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
    }),
    game: field.record(field.string({ maxLength: 2000 }), { doc: "Game-owned string values." }),
  },
  migrations: [],
  validate(body, _ctx, problems) {
    if (body.locale !== undefined && !SETTINGS_LOCALE.test(body.locale)) {
      problems.push({ path: "locale", message: 'expected a BCP 47 subset locale ("de", "de-AT")' });
    }
    if (!THEME_NAME.test(body.theme)) {
      problems.push({ path: "theme", message: '"style" or a Style Preset name' });
    }
    for (const key of Object.keys(body.game)) {
      if (!SETTINGS_GAME_KEY.test(key)) {
        problems.push({ path: `game.${key}`, message: `keys match ${SETTINGS_GAME_KEY.source}` });
      }
    }
  },
});
