/**
 * Parallax Layer look (REN-21, M03 contract §6.2, §6.3, §9.2): per-layer tint toward the horizon,
 * lightness and contrast from `style.parallax.l<n>`. Pure; the toy material uniforms
 * `parallaxTint`, `parallaxLightness`, `parallaxContrast` take these values
 * (`ToyMaterials.applyStyle`), and the graph applies {@link applyParallax}'s math in TSL.
 *
 * ```text
 * OKLab: c = mix(c, horizon, tint);  L += lightness;  L = 0.75 + (L − 0.75) · contrast
 * ```
 *
 * Entities without `parallaxLayer` (layer −1) get the identity: tint 0, lightness 0, contrast 1.
 *
 * @module
 */

import { styleChannel } from "@toyart/style";
import type { OklabColor } from "./cutout_params.ts";

/** Parallax Layers L0..L5 (the sky is L6). */
export const PARALLAX_LAYER_COUNT = 6;
/** The lightness contrast pivots around (storybook.md). */
export const PARALLAX_CONTRAST_PIVOT = 0.75;

/** The look of one Parallax Layer. */
export interface ParallaxParams {
  /** 0..1 mix toward the horizon color (OKLab). */
  tint: number;
  /** Added OKLab lightness. */
  lightness: number;
  /** Lightness contrast around {@link PARALLAX_CONTRAST_PIVOT}; 1 = unchanged. */
  contrast: number;
}

/** Style Vector offsets of `parallax.l<n>.{tint,lightness,contrast}`, per layer. */
const LAYER_OFFSETS: readonly (readonly [number, number, number])[] = Array.from(
  { length: PARALLAX_LAYER_COUNT },
  (_, layer) =>
    [
      styleChannel(`parallax.l${layer}.tint`),
      styleChannel(`parallax.l${layer}.lightness`),
      styleChannel(`parallax.l${layer}.contrast`),
    ] as const,
);

/** Reads layer `layer`'s look from a Style Vector into `out`; layer −1 (none) is the identity. */
export function readParallaxParams(
  vector: Readonly<Float64Array>,
  layer: number,
  out: ParallaxParams,
): ParallaxParams {
  const offsets = LAYER_OFFSETS[layer];
  if (offsets === undefined) {
    out.tint = 0;
    out.lightness = 0;
    out.contrast = 1;
    return out;
  }
  out.tint = vector[offsets[0]];
  out.lightness = vector[offsets[1]];
  out.contrast = vector[offsets[2]];
  return out;
}

/** Applies a layer's look to an OKLab color (the CPU reference of the graph). */
export function applyParallax(
  color: Readonly<OklabColor>,
  horizon: Readonly<OklabColor>,
  params: Readonly<ParallaxParams>,
  out: OklabColor,
): OklabColor {
  const l = color.l + (horizon.l - color.l) * params.tint + params.lightness;
  out.a = color.a + (horizon.a - color.a) * params.tint;
  out.b = color.b + (horizon.b - color.b) * params.tint;
  out.l = PARALLAX_CONTRAST_PIVOT + (l - PARALLAX_CONTRAST_PIVOT) * params.contrast;
  return out;
}
