/**
 * Allocation-free reads of Style Vector channels for the pure post, sky and fog parameter files
 * (M03 contract §6.6, invariant U2). Colors are OKLab in the vector; render works in linear sRGB.
 *
 * @module
 */

import { oklabToLinearSrgb, styleChannel } from "@toyart/style";

/** A linear sRGB color triple (written in place, never allocated per Frame). */
export interface LinearRgb {
  r: number;
  g: number;
  b: number;
}

/** An OKLab color triple. */
export interface OklabColor {
  l: number;
  a: number;
  b: number;
}

/** A fresh linear color (setup only). */
export function createLinearRgb(r = 0, g = 0, b = 0): LinearRgb {
  return { r, g, b };
}

/** A fresh OKLab color (setup only). */
export function createOklab(l = 0, a = 0, b = 0): OklabColor {
  return { l, a, b };
}

/** Offsets of the given channel paths, looked up once (TAE4010 for an unknown path). */
export function channelOffsets<const K extends string>(
  paths: Readonly<Record<K, string>>,
): Readonly<Record<K, number>> {
  const offsets = {} as Record<K, number>;
  for (const key of Object.keys(paths) as K[]) offsets[key] = styleChannel(paths[key]);
  return Object.freeze(offsets);
}

const rgbScratch = new Float64Array(3);

/** The color channel at `offset` (OKLab in the vector) as unclamped linear sRGB, into `out`. */
export function readLinearRgb(
  vector: Readonly<Float64Array>,
  offset: number,
  out: LinearRgb,
): LinearRgb {
  oklabToLinearSrgb(vector[offset], vector[offset + 1], vector[offset + 2], rgbScratch);
  out.r = Math.max(rgbScratch[0], 0);
  out.g = Math.max(rgbScratch[1], 0);
  out.b = Math.max(rgbScratch[2], 0);
  return out;
}

/** The color channel at `offset` as OKLab, into `out`. */
export function readOklab(
  vector: Readonly<Float64Array>,
  offset: number,
  out: OklabColor,
): OklabColor {
  out.l = vector[offset];
  out.a = vector[offset + 1];
  out.b = vector[offset + 2];
  return out;
}

/** A weight channel clamped to 0..1. */
export function readWeight(vector: Readonly<Float64Array>, offset: number): number {
  const value = vector[offset];
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

/** Scales `color` so its brightest channel is 1 (hue and chroma only; principles.md §3.4). */
export function normalizeBrightest(color: LinearRgb): LinearRgb {
  const brightest = Math.max(color.r, color.g, color.b, 1e-6);
  color.r /= brightest;
  color.g /= brightest;
  color.b /= brightest;
  return color;
}

/** Rec. 709 luminance of a linear color (the working color space of three.js). */
export function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** GLSL smoothstep. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = edge0 === edge1 ? (x < edge0 ? 0 : 1) : (x - edge0) / (edge1 - edge0);
  const clamped = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return clamped * clamped * (3 - 2 * clamped);
}

/** Clamp to 0..1. */
export function saturate(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}
