/**
 * Encoding a Style Preset into a Style Vector (M03 contract §4.1). Overrides and presets used as
 * layers are encoded with a mask by `encode_override.ts`.
 *
 * Absent optional values use {@link ABSENT_VALUES}; a `microDetail.recipe` of "none" is encoded as
 * strength 0 (the graph always comes from FAMILY_DETAIL_RECIPE); a family's absent `wrap` is
 * `shading.wrap`; an absent `lighting.key.space` is "camera"; branch-local DoF channels of an inactive case come from
 * BRANCH_DEFAULTS (tiltShift = Diorama's values, stage = Storybook's).
 *
 * @module
 */

import { dioramaPreset } from "../presets/diorama.ts";
import { storybookPreset } from "../presets/storybook.ts";
import { resolveStyleColor } from "../style_color.ts";
import type { StylePreset } from "../style_preset.ts";
import { hexToOklab } from "./oklab.ts";
import { STYLE_CHANNEL_SOURCES, STYLE_LAYOUT, type StyleChannelSource } from "./style_layout.ts";

/**
 * Values of absent optional fields, by the path suffix after the optional object (§4.1):
 * a missing back light is dark, missing bands are flat 1, missing terms are 0.
 */
export const ABSENT_VALUES: Readonly<Record<string, number | string>> = Object.freeze({
  "lighting.back.color": "#FFFFFF",
  "lighting.back.intensity": 0,
  "lighting.back.elevationDeg": 30,
  "lighting.back.azimuthDeg": 180,
  "shading.bands.softness": 0,
  "shading.specular.threshold": 1,
  "shading.specular.softness": 0,
  "shading.specular.intensity": 0,
  "sheen.amount": 0,
  "sheen.roughness": 0,
  "sheen.lighten": 0,
  "clearcoat.amount": 0,
  "clearcoat.roughness": 0,
  "emissive.intensity": 0,
  "emissive.pulsePeriodS": 1,
  "emissive.pulseAmount": 0,
  "transmission": 0,
  "microDetail.scale": 1,
  "microDetail.strength": 0,
});

/** Branch-local defaults of `post.dof` (§4.3): tiltShift from Diorama, stage from Storybook. */
const BRANCH_DEFAULTS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  tiltShift: dioramaPreset.post.dof as Record<string, unknown>,
  stage: storybookPreset.post.dof as Record<string, unknown>,
};

/** Encode `preset` into `out` (default: a new vector of STYLE_LAYOUT.size floats). */
export function encodeStyle(
  preset: Readonly<StylePreset>,
  out: Float64Array = new Float64Array(STYLE_LAYOUT.size),
): Float64Array {
  for (const source of STYLE_CHANNEL_SOURCES) encodeChannel(preset, source, out);
  return out;
}

function encodeChannel(
  preset: Readonly<StylePreset>,
  source: StyleChannelSource,
  out: Float64Array,
): void {
  const { channel } = source;
  const offset = channel.offset;
  if (source.variantTag !== undefined) {
    const holder = read(preset, source.segments) as Record<string, unknown> | undefined;
    out[offset] = holder?.[source.variantTag] === source.member ? 1 : 0;
    return;
  }
  const value = valueOf(preset, source);
  switch (channel.kind) {
    case "scalar":
    case "angle":
      out[offset] = numberOf(preset, source, value);
      return;
    case "weight":
      out[offset] = weightOf(source, value) ? 1 : 0;
      return;
    case "color": {
      const text = typeof value === "string" ? value : String(absentFor(channel.path) ?? "#FFFFFF");
      const hex = source.field.kind === "color" ? resolveStyleColor(preset.palette, text) : text;
      hexToOklab(hex, out, offset);
      return;
    }
  }
}

/** The raw field value, honouring inactive DoF branches. */
function valueOf(preset: Readonly<StylePreset>, source: StyleChannelSource): unknown {
  const variant = source.variantCase;
  if (variant !== undefined) {
    const holder = read(preset, variant.segments) as Record<string, unknown> | undefined;
    if (holder?.[variant.tag] !== variant.name) {
      return BRANCH_DEFAULTS[variant.name]?.[source.segments[source.segments.length - 1]];
    }
  }
  return read(preset, source.segments);
}

function numberOf(
  preset: Readonly<StylePreset>,
  source: StyleChannelSource,
  value: unknown,
): number {
  const path = source.channel.path;
  if (source.index !== undefined) {
    if (path.startsWith("shading.bands.")) return bandValue(preset, path, source.index);
    return Array.isArray(value) && typeof value[source.index] === "number"
      ? value[source.index]
      : 0;
  }
  if (path.endsWith(".microDetail.strength") && isNoneRecipe(preset, source)) return 0;
  if (typeof value === "number") return value;
  if (path.startsWith("materials.") && path.endsWith(".wrap")) return preset.shading.wrap;
  const absent = absentFor(path);
  return typeof absent === "number" ? absent : 0;
}

/** True when the family of a microDetail channel has the recipe "none" (encoded as strength 0). */
export function isNoneRecipe(preset: Readonly<StylePreset>, source: StyleChannelSource): boolean {
  const holder = read(preset, source.segments.slice(0, -1)) as { recipe?: unknown } | undefined;
  return holder?.recipe === "none";
}

/** Bands padded exactly like M01's toonParamsFromStyle (values repeat the last, thresholds pad 1). */
function bandValue(preset: Readonly<StylePreset>, path: string, index: number): number {
  const bands = preset.shading.bands;
  if (bands === undefined) return 1;
  const count = Math.min(5, Math.max(2, bands.values.length));
  if (path.startsWith("shading.bands.values.")) {
    if (bands.values.length === 0) return 1;
    return bands.values[Math.min(index, count - 1, bands.values.length - 1)];
  }
  return index < count - 1 && index < bands.thresholds.length ? bands.thresholds[index] : 1;
}

function weightOf(source: StyleChannelSource, value: unknown): boolean {
  if (source.member === undefined) return value === true;
  if (Array.isArray(value)) return value.includes(source.member);
  if (value === undefined && source.channel.path.startsWith("lighting.key.space=")) {
    return source.member === "camera";
  }
  return value === source.member;
}

/** ABSENT_VALUES entry for a channel path (exact path first, then the suffix after a family). */
function absentFor(path: string): number | string | undefined {
  if (Object.hasOwn(ABSENT_VALUES, path)) return ABSENT_VALUES[path];
  const parts = path.split(".");
  for (let start = 1; start < parts.length; start++) {
    const suffix = parts.slice(start).join(".");
    if (Object.hasOwn(ABSENT_VALUES, suffix)) return ABSENT_VALUES[suffix];
  }
  return undefined;
}

function read(root: unknown, segments: readonly string[]): unknown {
  let value = root;
  for (const segment of segments) {
    if (typeof value !== "object" || value === null) return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}
