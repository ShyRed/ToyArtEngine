/**
 * Toon material parameters derived from a Style Preset (REN-08). Pure and headless-tested.
 *
 * Since M03 the backend no longer reads these per Frame: the shared toy uniforms are written from
 * the Style Vector (`backend/style_uniforms.ts`, whose band channels are padded exactly like
 * {@link toonParamsFromStyle}), and the per-material values come from `family_params.ts`. These
 * functions stay as the public, preset-level view of the same numbers (tools, tests, docs). The
 * band layout is fixed (4 thresholds, 5 values), so changing a preset or the band count never
 * recompiles shaders: unused thresholds are padded with 1 and unused values repeat the last value,
 * so crossing a padded threshold changes nothing. The per-pixel lighting math is
 * `toy_lighting_math.ts`.
 *
 * @module
 */

import type { ColorRef, Hex } from "@toyart/core";
import {
  type MaterialFamilyId,
  resolveColor,
  resolveStyleColor,
  type StylePreset,
} from "@toyart/style";

/** Everything the shared toon uniforms hold, derived from the resolved Style Preset. */
export interface ToonParams {
  /** shading.mode: soft = 0, toon = 1. */
  readonly toonMix: number;
  /** Half-Lambert wrap (shading.wrap): 0 = plain Lambert, higher = light reaches further around. */
  readonly wrap: number;
  /** 0 when shading.bands is absent; otherwise 2..5. */
  readonly bandCount: number;
  /** Padded to 4 / 5 entries. */
  readonly bandThresholds: readonly [number, number, number, number];
  /** Brightness of each band, darkest first, padded to 5 entries. */
  readonly bandValues: readonly [number, number, number, number, number];
  /** Width of the smoothstep between bands (NdotL units). */
  readonly bandSoftness: number;
  /** The specular blob: smoothstep threshold, its softness and its strength. */
  readonly specular: {
    readonly threshold: number;
    readonly softness: number;
    readonly intensity: number;
  };
  /** Color shadowed and unlit areas are tinted toward. */
  readonly shadowTint: Hex;
  /** 0..1: how far shadowed areas move toward `shadowTint`. */
  readonly shadowStrength: number;
  /** Floor of the final brightness, so shadows never go black. */
  readonly minBrightness: number;
  /** Fresnel rim light: falloff power, strength and color. */
  readonly rim: { readonly power: number; readonly intensity: number; readonly color: Hex };
  /** OKLab lightness offsets at the top and bottom of each object (vertical gradient). */
  readonly gradient: { readonly top: number; readonly bottom: number };
}

/** Most bands the fixed uniform layout holds. */
const MAX_BANDS = 5;
/** Fewest bands a banded ramp has. */
const MIN_BANDS = 2;
/** Specular values when the preset has no `shading.specular`: no highlight. */
const NO_SPECULAR = { threshold: 1, softness: 0, intensity: 0 } as const;

/** The shared toon uniforms for a resolved Style Preset. */
export function toonParamsFromStyle(style: Readonly<StylePreset>): ToonParams {
  const { shading, lighting, palette, rim } = style;
  const bands = shading.bands;
  const bandCount = bands === undefined
    ? 0
    : Math.min(MAX_BANDS, Math.max(MIN_BANDS, bands.values.length));

  // Values: the preset's values, then the last one repeated. Without bands the ramp is flat 1.
  const values = [1, 1, 1, 1, 1];
  if (bands !== undefined && bands.values.length > 0) {
    for (let index = 0; index < MAX_BANDS; index++) {
      values[index] = bands.values[Math.min(index, bandCount - 1, bands.values.length - 1)];
    }
  }
  // Thresholds: one between each pair of used values, then padded with 1.
  const thresholds = [1, 1, 1, 1];
  if (bands !== undefined) {
    for (let index = 0; index < bandCount - 1 && index < bands.thresholds.length; index++) {
      thresholds[index] = bands.thresholds[index];
    }
  }

  const specular = shading.specular ?? NO_SPECULAR;
  return {
    toonMix: shading.mode === "toon" ? 1 : 0,
    wrap: shading.wrap,
    bandCount,
    bandThresholds: [thresholds[0], thresholds[1], thresholds[2], thresholds[3]],
    bandValues: [values[0], values[1], values[2], values[3], values[4]],
    bandSoftness: bands?.softness ?? 0,
    specular: {
      threshold: specular.threshold,
      softness: specular.softness,
      intensity: specular.intensity,
    },
    shadowTint: palette.shadowTint,
    shadowStrength: lighting.shadows.strength,
    minBrightness: lighting.shadows.minBrightness,
    rim: {
      power: rim.power,
      intensity: rim.intensity,
      color: resolveStyleColor(palette, rim.color),
    },
    gradient: { top: shading.gradient.top, bottom: shading.gradient.bottom },
  };
}

/**
 * Per-material inputs: resolved base color plus the family's roughness/metalness/wrap (-1 = use global wrap).
 * An unknown Palette Slot throws TAE4002 (from `resolveColor`); render sync logs it as a warning
 * and draws magenta instead.
 */
export function toonSurfaceFromStyle(
  style: Readonly<StylePreset>,
  family: MaterialFamilyId,
  color: ColorRef,
): { color: Hex; roughness: number; metalness: number; wrap: number } {
  const familyStyle = style.materials[family];
  return {
    color: resolveColor(style, color),
    roughness: familyStyle.roughness,
    metalness: familyStyle.metalness,
    wrap: familyStyle.wrap ?? -1,
  };
}
