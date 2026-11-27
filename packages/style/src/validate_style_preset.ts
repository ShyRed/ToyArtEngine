/**
 * Style Preset validation (STY-01).
 *
 * Two layers, and every problem of both is reported at once:
 *
 * 1. The schema (`validateData(stylePresetFields, ...)`): kinds, ranges, `#RRGGBB` colors, unknown
 *    fields with did-you-mean hints.
 * 2. Rules a field schema cannot express: toon shading needs bands, band list lengths and order,
 *    near plane before far plane, kebab-case slot ids, the reserved gameplay slots every palette
 *    must have, VFX palette entries that name existing slots.
 *
 * @module
 */

import { validateData, type ValidationProblem } from "@toyart/core";
import { styleErrors } from "./style_errors.ts";
import { stylePresetFields } from "./style_preset_schema.ts";
import type { StylePreset } from "./style_preset.ts";

/** Gameplay slots every palette must define (principles.md §3.5). */
export const REQUIRED_PALETTE_SLOTS: readonly string[] = [
  "hero-primary",
  "hero-accent",
  "collectible",
  "hazard",
  "hazard-stripe",
  "cream",
];

/** Palette slot ids are kebab-case, the same rule `field.color` uses for slot references. */
const SLOT_ID = /^[a-z][a-z0-9-]*$/;
const HEX = /^#[0-9A-Fa-f]{6}$/;

/** Fewest and most toon bands the renderer's fixed uniform layout supports. */
const MIN_BANDS = 2;
const MAX_BANDS = 5;

/** Validates every field and range; throws TAE4001 listing every problem. Toon mode without bands is a problem. */
export function validateStylePreset(value: unknown): StylePreset {
  const problems = styleProblems(value);
  if (problems.length > 0) {
    throw styleErrors.invalidStylePreset({ id: presetIdOf(value) }, problems);
  }
  return value as StylePreset;
}

/** Every problem in `value` as a Style Preset. Never throws. */
export function styleProblems(value: unknown): ValidationProblem[] {
  if (!isRecord(value)) {
    return [{
      path: "(root)",
      message: "A Style Preset must be an object.",
      expected: "object",
      received: describe(value),
    }];
  }
  return [...validateData(stylePresetFields, value), ...ruleProblems(value)];
}

/** Problems a field schema cannot express. Reads defensively: the schema layer reports bad shapes. */
function ruleProblems(preset: Record<string, unknown>): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  shadingRules(field(preset, "shading"), problems);
  cameraRules(field(preset, "camera"), problems);
  const slots = field(field(preset, "palette"), "slots");
  paletteRules(slots, problems);
  vfxRules(field(field(preset, "vfx"), "palette"), slots, problems);
  return problems;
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
