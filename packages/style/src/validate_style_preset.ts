/**
 * Style Preset validation (STY-01).
 *
 * Two layers, and every problem of both is reported at once:
 *
 * 1. The schema (`validateData(stylePresetFields, ...)`): kinds, ranges, `#RRGGBB` colors, unknown
 *    fields with did-you-mean hints.
 * 2. Rules a field schema cannot express: toon shading needs bands, band list lengths and order,
 *    near plane before far plane, kebab-case slot ids, the reserved gameplay slots every palette
 *    must have, VFX palette entries that name existing slots, and the M03 rules of
 *    `validate_style_rules.ts` (detail recipes, metalness, ranges, every StyleColor resolves) and
 *    the Audio Feel role sounds of `validate_audio_feel.ts`.
 *
 * @module
 */

import { field as schemaField, validateData, type ValidationProblem } from "@toyart/core";
import { styleErrors } from "./style_errors.ts";
import { stylePresetFields } from "./style_preset_schema.ts";
import type { StylePalette, StylePreset } from "./style_preset.ts";
import { audioFeelRuleProblems } from "./validate_audio_feel.ts";
import { m03RuleProblems } from "./validate_style_rules.ts";
import { paletteFields } from "./schema/palette.ts";
import { moodProblems, validateMoods } from "./moods/lighting_mood.ts";

/** Gameplay slots every palette must define (principles.md §3.5). */
export const REQUIRED_PALETTE_SLOTS: readonly string[] = [
  "hero-primary",
  "hero-accent",
  "collectible",
  "hazard",
  "hazard-stripe",
  "cream",
];

/** A named palette as a one-field schema (registerPalette). */
const PALETTE_SCHEMA = { palette: schemaField.object(paletteFields) };

/** Palette slot ids are kebab-case, the same rule `field.color` uses for slot references. */
const SLOT_ID = /^[a-z][a-z0-9-]*$/;
const HEX = /^#[0-9A-Fa-f]{6}$/;

/** Fewest and most toon bands the renderer's fixed uniform layout supports. */
const MIN_BANDS = 2;
const MAX_BANDS = 5;

/**
 * Validates every field and range; throws TAE4001 listing every problem. Toon mode without bands is
 * a problem. A top-level `"$schema"` string (the editor hint every `*.style.json` starts with, §3.3)
 * is ignored and left out of the returned preset, so a parsed preset file registers as it is.
 * Lighting Mood problems (a section a Mood may not touch, an active `mood` that is not a key of
 * `moods`) throw TAE4015 first.
 */
export function validateStylePreset(value: unknown): StylePreset {
  const preset = withoutSchemaKey(value);
  if (isRecord(preset)) validateMoods(preset); // TAE4015 before the schema's unknown-field report
  const problems = styleProblems(preset);
  if (problems.length > 0) {
    throw styleErrors.invalidStylePreset({ id: presetIdOf(preset) }, problems);
  }
  return preset as StylePreset;
}

/** Every problem in `value` as a Style Preset (a top-level `"$schema"` string is ignored). Never throws. */
export function styleProblems(input: unknown): ValidationProblem[] {
  const value = withoutSchemaKey(input);
  if (!isRecord(value)) {
    return [{
      path: "(root)",
      message: "A Style Preset must be an object.",
      expected: "object",
      received: describe(value),
    }];
  }
  return [...validateData(stylePresetFields, value), ...styleRuleProblems(value)];
}

/** `value` without a top-level `"$schema"` string (a shallow copy), else `value` itself. */
function withoutSchemaKey(value: unknown): unknown {
  if (!isRecord(value) || typeof value.$schema !== "string") return value;
  const { $schema: _schema, ...rest } = value;
  return rest;
}

/**
 * Problems a field schema cannot express (layer 2 above). Reads defensively: the schema layer
 * reports bad shapes. Exported for formats that embed a preset (`stylePresetDocumentFormat`).
 */
export function styleRuleProblems(preset: Record<string, unknown>): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  shadingRules(field(preset, "shading"), problems);
  cameraRules(field(preset, "camera"), problems);
  const slots = field(field(preset, "palette"), "slots");
  paletteRules(slots, problems);
  vfxRules(field(field(preset, "vfx"), "palette"), slots, problems);
  m03RuleProblems(preset, problems);
  audioFeelRuleProblems(preset, problems);
  problems.push(...moodProblems(preset));
  return problems;
}

/** Validates a named palette (registerPalette): the palette schema, slot ids, gameplay slots (TAE4001). */
export function validateStylePalette(id: string, value: unknown): StylePalette {
  const problems = validateData(PALETTE_SCHEMA, { palette: value });
  paletteRules(field(value, "slots"), problems);
  if (problems.length > 0) throw styleErrors.invalidStylePreset({ id: `palette ${id}` }, problems);
  return value as StylePalette;
}

function shadingRules(shading: unknown, problems: ValidationProblem[]): void {
  if (!isRecord(shading)) return;
  const bands = shading.bands;
  if (shading.mode === "toon" && bands === undefined) {
    problems.push({
      path: "shading.bands",
      message: 'Toon shading needs bands: { thresholds, values, softness }, or use mode "soft".',
      expected: "bands object",
      received: "undefined",
    });
  }
  if (!isRecord(bands)) return;
  const { thresholds, values } = bands;
  if (!Array.isArray(thresholds) || !Array.isArray(values)) return;
  if (values.length < MIN_BANDS || values.length > MAX_BANDS) {
    problems.push({
      path: "shading.bands.values",
      message: `Toon shading needs ${MIN_BANDS} to ${MAX_BANDS} bands.`,
      expected: `${MIN_BANDS}..${MAX_BANDS} values`,
      received: `${values.length} values`,
    });
  }
  if (thresholds.length !== values.length - 1) {
    problems.push({
      path: "shading.bands.thresholds",
      message: "There must be exactly one threshold fewer than band values.",
      expected: `${Math.max(values.length - 1, 0)} thresholds`,
      received: `${thresholds.length} thresholds`,
    });
  }
  for (let i = 1; i < thresholds.length; i++) {
    const previous = thresholds[i - 1];
    const current = thresholds[i];
    if (typeof previous === "number" && typeof current === "number" && current <= previous) {
      problems.push({
        path: `shading.bands.thresholds[${i}]`,
        message: "Band thresholds must be strictly ascending.",
        expected: `> ${previous}`,
        received: String(current),
      });
    }
  }
}

function cameraRules(camera: unknown, problems: ValidationProblem[]): void {
  if (!isRecord(camera)) return;
  const { near, far } = camera;
  if (typeof near === "number" && typeof far === "number" && near >= far) {
    problems.push({
      path: "camera.near",
      message: "The near plane must be closer than the far plane.",
      expected: `< ${far}`,
      received: String(near),
    });
  }
}

function paletteRules(slots: unknown, problems: ValidationProblem[]): void {
  if (!isRecord(slots)) return;
  for (const id of Object.keys(slots)) {
    if (!SLOT_ID.test(id)) {
      problems.push({
        path: `palette.slots.${id}`,
        message: 'Palette slot ids are kebab-case ("felt-grass").',
        expected: "/^[a-z][a-z0-9-]*$/",
        received: JSON.stringify(id),
      });
    }
  }
  for (const id of REQUIRED_PALETTE_SLOTS) {
    if (!Object.hasOwn(slots, id)) {
      problems.push({
        path: `palette.slots.${id}`,
        message: `Every palette needs the gameplay slot "${id}" (principles.md §3.5).`,
        expected: "#RRGGBB",
        received: "undefined",
      });
    }
  }
}

function vfxRules(palette: unknown, slots: unknown, problems: ValidationProblem[]): void {
  if (!Array.isArray(palette) || !isRecord(slots)) return;
  palette.forEach((entry, index) => {
    if (typeof entry !== "string" || HEX.test(entry) || !SLOT_ID.test(entry)) return;
    if (!Object.hasOwn(slots, entry)) {
      problems.push({
        path: `vfx.palette[${index}]`,
        message: `No palette slot "${entry}".`,
        expected: "a slot id from palette.slots",
        received: JSON.stringify(entry),
      });
    }
  });
}

function presetIdOf(value: unknown): string {
  return isRecord(value) && typeof value.id === "string" ? value.id : "(no id)";
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describe(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}
