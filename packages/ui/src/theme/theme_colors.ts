/**
 * Colour math of the UI Theme's derived tokens (UI-09, M05 contract §6.1): the OKLCH depth colour
 * with gamut mapping, WCAG relative luminance and contrast, and the contrast-picked label colour.
 * Allocation-free on the hot path: callers pass their own scratch arrays (no module-level mutable
 * state, I8) and hex strings are parsed by char codes.
 *
 * M22 (§3.1): the lightness, mix and compositing helpers of the derived primitives
 * (`theme_derived.ts`) and of the High Contrast variant. They allocate and run only when an input
 * colour changed.
 *
 * @module
 */

import { hexToOklab, oklabToHex, oklabToLinearSrgb } from "@toyart/style";
import type { Hex } from "@toyart/core";

/** OKLCH lightness step of a depth colour (TUNED, §6.1). */
export const DEPTH_LIGHTNESS_STEP = 0.12;
/** Slack for "inside sRGB" in linear channel units (float error of the OKLab round trip). */
const GAMUT_EPSILON = 1e-6;
/** Bisection steps of the chroma reduction (2^-20 of the chroma: far below one 8-bit step). */
const GAMUT_STEPS = 20;

/** True when OKLab (L, a, b) lies inside the sRGB gamut (`scratch`: three floats, overwritten). */
export function insideSrgb(
  lightness: number,
  a: number,
  b: number,
  scratch: Float64Array = new Float64Array(3),
): boolean {
  oklabToLinearSrgb(lightness, a, b, scratch);
  for (let i = 0; i < 3; i++) {
    const channel = scratch[i];
    if (channel < -GAMUT_EPSILON || channel > 1 + GAMUT_EPSILON) return false;
  }
  return true;
}

/**
 * Writes the depth colour of OKLab (L, a, b) into `out[offset..offset+2]`: OKLCH lightness minus
 * {@link DEPTH_LIGHTNESS_STEP}, the hue kept, and the chroma reduced (bisection) until the colour
 * is inside sRGB — gamut mapping, never per-channel clipping. `scratch` (three floats) is
 * overwritten.
 */
export function depthOklab(
  lightness: number,
  a: number,
  b: number,
  out: Float64Array,
  offset = 0,
  scratch: Float64Array = new Float64Array(3),
): Float64Array {
  const depthLightness = Math.max(0, lightness - DEPTH_LIGHTNESS_STEP);
  const chroma = Math.hypot(a, b);
  if (chroma === 0 || insideSrgb(depthLightness, a, b, scratch)) {
    out[offset] = depthLightness;
    out[offset + 1] = a;
    out[offset + 2] = b;
    return out;
  }
  let low = 0; // inside
  let high = 1; // outside (scale of the chroma)
  for (let step = 0; step < GAMUT_STEPS; step++) {
    const middle = (low + high) / 2;
    if (insideSrgb(depthLightness, a * middle, b * middle, scratch)) low = middle;
    else high = middle;
  }
  out[offset] = depthLightness;
  out[offset + 1] = a * low;
  out[offset + 2] = b * low;
  return out;
}

/** The depth colour of OKLab (L, a, b) as `#RRGGBB` (allocates: tools and themeVariables). */
export function depthHex(lightness: number, a: number, b: number): Hex {
  const depth = depthOklab(lightness, a, b, new Float64Array(3));
  return oklabToHex(depth[0], depth[1], depth[2]);
}

/** One hex digit's value (no allocation). */
function hexDigit(code: number): number {
  if (code >= 48 && code <= 57) return code - 48; // 0-9
  if (code >= 65 && code <= 70) return code - 55; // A-F
  if (code >= 97 && code <= 102) return code - 87; // a-f
  return 0;
}

/** The 8-bit channel `index` (0 red, 1 green, 2 blue) of `#RRGGBB`. */
export function hexChannel(hex: string, index: number): number {
  const at = 1 + index * 2;
  return hexDigit(hex.charCodeAt(at)) * 16 + hexDigit(hex.charCodeAt(at + 1));
}

/** sRGB 8-bit channel to linear (WCAG 2.x formula). */
function channelLuminance(value8: number): number {
  const value = value8 / 255;
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance of `#RRGGBB`. */
export function relativeLuminance(hex: string): number {
  return 0.2126 * channelLuminance(hexChannel(hex, 0)) +
    0.7152 * channelLuminance(hexChannel(hex, 1)) +
    0.0722 * channelLuminance(hexChannel(hex, 2));
}

/** WCAG contrast ratio of two `#RRGGBB` colours (1..21). */
export function contrastRatio(first: string, second: string): number {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Whichever of `text` and `panel` has the higher contrast on `fill` (ties: `text`). */
export function pickOnColor(fill: string, text: Hex, panel: Hex): Hex {
  return contrastRatio(panel, fill) > contrastRatio(text, fill) ? panel : text;
}

/** `--toy-shadow-soft` for an ink colour: `0 8px 20px rgb(<r> <g> <b> / 0.18)` (never black). */
export function softShadow(text: string): string {
  return `0 8px 20px rgb(${hexChannel(text, 0)} ${hexChannel(text, 1)} ${
    hexChannel(text, 2)
  } / 0.18)`;
}

/** Rounds a size to 0.5 px and formats it ("4px", "2.5px"). */
export function halfPixel(value: number): string {
  return `${Math.round(value * 2) / 2}px`;
}

/** Bisection steps of the lightness searches (far below one 8-bit step). */
const SEARCH_STEPS = 24;

/** `hex` at OKLab lightness `lightness`, hue kept, chroma reduced into sRGB (gamut mapping). */
export function withLightness(hex: string, lightness: number, maxChroma = Infinity): Hex {
  const [, a, b] = hexToOklab(hex);
  const chroma = Math.hypot(a, b);
  const clamped = Math.min(1, Math.max(0, lightness));
  let scale = chroma > maxChroma ? maxChroma / chroma : 1;
  const scratch = new Float64Array(3);
  while (scale > 1e-3 && !insideSrgb(clamped, a * scale, b * scale, scratch)) scale *= 0.9;
  if (!insideSrgb(clamped, a * scale, b * scale, scratch)) scale = 0;
  return oklabToHex(clamped, a * scale, b * scale);
}

/**
 * `fill` moved in lightness toward `farL` until `against` on it reaches `ratio`: the smallest move
 * that does (bisection), or the far end when none does. Unchanged (upper case) when it passes.
 */
export function contrastingFill(fill: string, against: string, farL: number, ratio: number): Hex {
  if (contrastRatio(fill, against) >= ratio) return fill.toUpperCase() as Hex;
  let near = hexToOklab(fill)[0]; // fails
  let far = farL; // assumed to pass
  for (let step = 0; step < SEARCH_STEPS; step++) {
    const middle = (near + far) / 2;
    if (contrastRatio(withLightness(fill, middle), against) >= ratio) far = middle;
    else near = middle;
  }
  return withLightness(fill, far);
}

/** `from` moved by `amount` (0..1) toward `to` in OKLab. */
export function mixOklab(from: string, to: string, amount: number): Hex {
  const a = hexToOklab(from);
  const b = hexToOklab(to);
  return oklabToHex(
    a[0] + (b[0] - a[0]) * amount,
    a[1] + (b[1] - a[1]) * amount,
    a[2] + (b[2] - a[2]) * amount,
  );
}

/** `top` at opacity `alpha` over the opaque `bottom`, blended in sRGB as browsers do. */
export function compositeOver(top: string, alpha: number, bottom: string): Hex {
  let text = "#";
  for (let i = 0; i < 3; i++) {
    const value = Math.round(hexChannel(top, i) * alpha + hexChannel(bottom, i) * (1 - alpha));
    text += value.toString(16).toUpperCase().padStart(2, "0");
  }
  return text as Hex;
}
