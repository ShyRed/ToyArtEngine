/**
 * Migrations of the `settings` Data Document (M14 contract §15).
 *
 * v1 -> v2 adds the audio section (`audio.volumes` per Bus, `audio.mono`) and the caption
 * settings of `accessibility` (`subtitles`, `captions`, `subtitleSize`, `subtitleBackground`,
 * `soundCues`) with their defaults. v2 -> v3 (M16 contract §17.4) adds `graphics.resolutionScale`
 * (default 1). v3 -> v4 (M18 contract §3) adds `input.touchLayout`, eight accessibility settings
 * and `graphics.dynamicResolution` / `graphics.frameRateCap`. v4 -> v5 (M22 contract §13.6) adds
 * `accessibility.menuRepeatDelayS` and `menuRepeatIntervalS`. The defaults are written out here, not read from `DEFAULT_SETTINGS`, so a step never
 * changes when later versions retune the defaults.
 *
 * @module
 */

import type { DocumentMigration } from "@toyart/assets";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The v2 defaults the v1 -> v2 step fills in. */
const V2_AUDIO = { master: 1, music: 0.8, sfx: 1, ui: 1, ambience: 1, voice: 1 } as const;
const V2_ACCESSIBILITY = {
  subtitles: true,
  captions: false,
  subtitleSize: "medium",
  subtitleBackground: 0.6,
  soundCues: false,
} as const;

/**
 * The v1 -> v2 step: adds `audio` and the caption keys of `accessibility` (values already present
 * are kept; a non-object `accessibility` is left for validation to report). Pure.
 */
export function settingsV1ToV2(body: Record<string, unknown>): Record<string, unknown> {
  const audio = isPlainObject(body.audio) ? body.audio : {};
  const volumes = isPlainObject(audio.volumes) ? audio.volumes : {};
  const next: Record<string, unknown> = {
    ...body,
    audio: { ...audio, volumes: { ...V2_AUDIO, ...volumes }, mono: audio.mono ?? false },
  };
  if (body.accessibility === undefined || isPlainObject(body.accessibility)) {
    next.accessibility = { ...V2_ACCESSIBILITY, ...(body.accessibility ?? {}) };
  }
  return next;
}

/**
 * The v2 -> v3 step: adds `graphics` with `resolutionScale` 1 (a value already present is kept; a
 * non-object `graphics` is left for validation to report). Pure.
 */
export function settingsV2ToV3(body: Record<string, unknown>): Record<string, unknown> {
  if (body.graphics !== undefined && !isPlainObject(body.graphics)) return { ...body };
  return { ...body, graphics: { resolutionScale: 1, ...(body.graphics ?? {}) } };
}

/** The v4 defaults the v3 -> v4 step fills in (M18 §3). */
const V4_TOUCH_LAYOUT = { mirrored: false, scale: 1, opacity: 0.7, controls: {} } as const;
const V4_ACCESSIBILITY = {
  textScale: 1,
  colorVision: "off",
  highContrast: false,
  reduceFlashing: false,
  holdToToggle: false,
  gameSpeed: 1,
  jumpAssist: false,
  aimAssist: false,
} as const;
const V4_GRAPHICS = { dynamicResolution: true, frameRateCap: "auto" } as const;

/** `{ ...defaults, ...value }` for an absent or object value; anything else is left for validation. */
function withDefaults(value: unknown, defaults: Record<string, unknown>): unknown {
  if (value === undefined) return structuredClone(defaults);
  return isPlainObject(value) ? { ...structuredClone(defaults), ...value } : value;
}

/**
 * The v3 -> v4 step: adds `input.touchLayout`, the text scale, colour vision, high contrast,
 * reduced flashing and assist settings of `accessibility`, and `graphics.dynamicResolution` (true)
 * and `graphics.frameRateCap` ("auto"). Values already present are kept; a non-object section is
 * left for validation to report. Pure.
 */
export function settingsV3ToV4(body: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...body };
  if (body.input === undefined || isPlainObject(body.input)) {
    const input = body.input ?? {};
    next.input = { ...input, touchLayout: withDefaults(input.touchLayout, V4_TOUCH_LAYOUT) };
  }
  next.accessibility = withDefaults(body.accessibility, V4_ACCESSIBILITY);
  next.graphics = withDefaults(body.graphics, V4_GRAPHICS);
  return next;
}

/** The v5 defaults the v4 -> v5 step fills in (M22 §13.6). */
const V5_ACCESSIBILITY = { menuRepeatDelayS: 0.4, menuRepeatIntervalS: 0.12 } as const;

/**
 * The v4 -> v5 step: adds the menu repeat delay (0.4 s) and interval (0.12 s) to `accessibility`.
 * Values already present are kept; a non-object section is left for validation to report. Pure.
 */
export function settingsV4ToV5(body: Record<string, unknown>): Record<string, unknown> {
  return { ...body, accessibility: withDefaults(body.accessibility, V5_ACCESSIBILITY) };
}

/** The `settings` migrations, in order. */
export const SETTINGS_MIGRATIONS: readonly DocumentMigration[] = /* @__PURE__ */ Object.freeze([
  {
    from: 1,
    doc:
      "Adds audio (volumes per Bus, mono) and the subtitle, caption and sound cue settings of accessibility.",
    migrate: settingsV1ToV2,
  },
  {
    from: 2,
    doc: "Adds graphics.resolutionScale (default 1).",
    migrate: settingsV2ToV3,
  },
  {
    from: 3,
    doc:
      "Adds input.touchLayout, accessibility textScale, colorVision, highContrast, reduceFlashing, holdToToggle, gameSpeed, jumpAssist and aimAssist, and graphics dynamicResolution (true) and frameRateCap (auto).",
    migrate: settingsV3ToV4,
  },
  {
    from: 4,
    doc: "Adds accessibility menuRepeatDelayS (0.4) and menuRepeatIntervalS (0.12).",
    migrate: settingsV4ToV5,
  },
]);
