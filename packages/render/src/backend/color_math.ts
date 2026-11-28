/**
 * OKLab ↔ linear sRGB for the per-Frame style writes, allocation-free: colors travel in arrays and
 * color objects, never as double arguments or return values (V8 boxes those when a call is not
 * inlined, which would allocate every Frame, U11). Same math as `@toyart/style`'s `oklab.ts`.
 *
 * @module
 */

/** A linear-sRGB target (a three.js Color or a plain triple). */
export interface LinearColorTarget {
  r: number;
  g: number;
  b: number;
}

/** Writes the OKLab triple at `source[offset..offset+2]` into `out` as linear sRGB, clamped at 0. */
export function oklabToLinearColor(
  source: Readonly<ArrayLike<number>>,
  offset: number,
  out: LinearColorTarget,
): void {
  const lightness = source[offset];
  const a = source[offset + 1];
  const b = source[offset + 2];
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  out.r = Math.max(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, 0);
  out.g = Math.max(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, 0);
  out.b = Math.max(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s, 0);
}

/** Writes the OKLab of a linear-sRGB color into `out[0..2]`. */
export function linearColorToOklab(color: Readonly<LinearColorTarget>, out: Float64Array): void {
  const r = color.r;
  const g = color.g;
  const b = color.b;
  // `** (1 / 3)` instead of Math.cbrt: TurboFan inlines it (cbrt's argument would be boxed).
  // Linear colors here are never negative, so the real cube root equals the power.
  const l = Math.max(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0) ** (1 / 3);
  const m = Math.max(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0) ** (1 / 3);
  const s = Math.max(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b, 0) ** (1 / 3);
  out[0] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}
