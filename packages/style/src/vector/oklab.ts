/**
 * OKLab color math (Björn Ottosson's OKLab, sRGB D65), allocation-free (M03 contract §4.1).
 *
 * Every color channel of the Style Vector and the Palette Vector is OKLab (L, a, b). The `*Into`
 * style functions write three floats into a caller-owned array at an offset, so hot paths
 * (style evaluation, the uniform upload, the QA-04 comparator) never allocate. `tools/visual`
 * imports `srgb8ToOklab` from `@toyart/style`.
 *
 * @module
 */

import type { Hex } from "@toyart/core";

/** A writable float triple target: a Float64Array, a Float32Array or a plain number array. */
export type FloatTarget = { [index: number]: number; readonly length: number };

/** sRGB transfer function decode (0..1 encoded -> 0..1 linear). */
export function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

/** sRGB transfer function encode (0..1 linear -> 0..1 encoded); negative values map to 0 and below. */
export function linearToSrgb(value: number): number {
  return value <= 0.0031308 ? value * 12.92 : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
}

/** Linear sRGB -> OKLab, written to `out[offset..offset+2]`. Returns `out`. */
export function linearSrgbToOklab<T extends FloatTarget>(
  r: number,
  g: number,
  b: number,
  out: T,
  offset = 0,
): T {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[offset] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[offset + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[offset + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return out;
}

/** OKLab -> linear sRGB (unclamped), written to `out[offset..offset+2]`. Returns `out`. */
export function oklabToLinearSrgb<T extends FloatTarget>(
  lightness: number,
  a: number,
  b: number,
  out: T,
  offset = 0,
): T {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  out[offset] = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  out[offset + 1] = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  out[offset + 2] = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return out;
}

/** 8-bit sRGB (0..255 per channel) -> OKLab, written to `out[offset..offset+2]`. Returns `out`. */
export function srgb8ToOklab<T extends FloatTarget>(
  r: number,
  g: number,
  b: number,
  out: T,
  offset = 0,
): T {
  return linearSrgbToOklab(
    srgbToLinear(r / 255),
    srgbToLinear(g / 255),
    srgbToLinear(b / 255),
    out,
    offset,
  );
}

const HEX = /^#[0-9A-Fa-f]{6}$/;

/**
 * `#RRGGBB` -> OKLab, written to `out[offset..offset+2]` (default: a new Float64Array(3)).
 * Throws a plain Error for anything but `#RRGGBB` (callers validate first).
 */
export function hexToOklab<T extends FloatTarget = Float64Array>(
  hex: string,
  out: T = new Float64Array(3) as unknown as T,
  offset = 0,
): T {
  if (!HEX.test(hex)) throw new Error(`hexToOklab: "${hex}" is not #RRGGBB`);
  const value = Number.parseInt(hex.slice(1), 16);
  return srgb8ToOklab((value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff, out, offset);
}

/** Reused scratch for {@link oklabToHex}. */
const rgbScratch = new Float64Array(3);

/** OKLab -> `#RRGGBB` (uppercase), clamped to the sRGB gamut and rounded per channel. */
export function oklabToHex(lightness: number, a: number, b: number): Hex {
  oklabToLinearSrgb(lightness, a, b, rgbScratch);
  let text = "#";
  for (let i = 0; i < 3; i++) {
    const encoded = linearToSrgb(Math.min(1, Math.max(0, rgbScratch[i])));
    const byte = Math.round(Math.min(1, Math.max(0, encoded)) * 255);
    text += byte.toString(16).toUpperCase().padStart(2, "0");
  }
  return text as Hex;
}
