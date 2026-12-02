/**
 * Palette and light of the procgen preview (M11 §14.1): Palette Slots resolved against a shipped
 * Style Preset (`packages/style/presets/*.style.json`) as linear RGB, and the preset's key light
 * direction for the view's camera yaw.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import { dioramaPreset, storybookPreset, type StylePreset } from "@toyart/style";
import { keyLightDirection } from "../../packages/render/src/lighting/light_params.ts";

/** The Style Presets a preview can use. */
export const PREVIEW_STYLES = ["diorama", "storybook"] as const;
/** One of {@link PREVIEW_STYLES}. */
export type PreviewStyle = typeof PREVIEW_STYLES[number];

/** A linear RGB color, each channel 0..1. */
export type LinearRgb = readonly [number, number, number];

/** Linear RGB of a `#RRGGBB` hex color (sRGB transfer function decoded). */
export function hexToLinear(hex: string): LinearRgb {
  const value = Number.parseInt(hex.slice(1, 7), 16);
  const channel = (shift: number) => srgbToLinear(((value >> shift) & 0xff) / 255);
  return [channel(16), channel(8), channel(0)];
}

/** The sRGB transfer function, decoding (0..1 in, 0..1 out). */
export function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

/** The sRGB transfer function, encoding into a byte (clamped, rounded). */
export function linearToSrgbByte(value: number): number {
  const v = Math.min(1, Math.max(0, value));
  const encoded = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.round(encoded * 255);
}

/** The colors a preview draws with. */
export interface PreviewPalette {
  /** Linear color of a Palette Slot; an unknown slot draws as `ink`. */
  color(slot: string): LinearRgb;
  /** The cell background (`warm-paper`). */
  readonly background: LinearRgb;
  /** The silhouette edge color (`ink`). */
  readonly ink: LinearRgb;
  /** The shadow band tint (the preset's `shadowTint`). */
  readonly shadowTint: LinearRgb;
}

/** The shipped Style Preset named `style`. */
export function previewStylePreset(style: PreviewStyle): Readonly<StylePreset> {
  return style === "storybook" ? storybookPreset : dioramaPreset;
}

/** The palette of a Style Preset, slots converted to linear RGB once. */
export function previewPalette(preset: Readonly<StylePreset>): PreviewPalette {
  const slots = new Map<string, LinearRgb>();
  for (const [name, hex] of Object.entries(preset.palette.slots)) {
    slots.set(name, hexToLinear(hex));
  }
  const ink = hexToLinear(preset.palette.ink);
  return {
    color: (slot) => slots.get(slot) ?? ink,
    background: slots.get("warm-paper") ?? hexToLinear("#EFE0C8"),
    ink,
    shadowTint: hexToLinear(preset.palette.shadowTint),
  };
}

/** Unit vector toward the preset's key light, for a camera at `cameraYawDeg`. */
export function previewLightDirection(preset: Readonly<StylePreset>, cameraYawDeg: number): Vec3 {
  return keyLightDirection({ x: 0, y: 0, z: 0 }, preset.lighting.key, cameraYawDeg);
}
