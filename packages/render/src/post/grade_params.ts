/**
 * Grade, vignette, grain and the L floor toe (M03 contract §8.1 stages 8–11): uniforms from the
 * Frame's Style Vector plus a CPU mirror of the per-pixel math. Pure; the CPU mirror is what
 * `grade_params_test.ts` checks against the art-style rules (darkest L 0.22, checklist item 4).
 *
 * Per pixel, with `c` arriving tone-mapped and sRGB-encoded:
 *
 * ```text
 * lin = srgbToLinear(c)
 * lin *= temperatureScale                                   w / luminance(w), w = (1 + t, 1, 1 − t)
 * lin = mix(lin, liftColor, liftAmount · (1 − luminance(lin)))
 * lin *= gainScale                                          mix(1, gain / max3(gain), gainAmount)
 * lab = oklab(lin); lab.ab *= saturation; lab.L = 0.6 + (lab.L − 0.6) · contrast
 * lab = mix(lab, vignetteLab, intensity · mask); lab.L += grainOffset
 * lab.L = lab.L < 0.30 ? 0.22 + max(lab.L, 0) · (0.08 / 0.30) : lab.L
 * c = linearToSrgb(saturate(linear(lab)))
 * ```
 *
 * @module
 */

import { linearSrgbToOklab, linearToSrgb, oklabToLinearSrgb, srgbToLinear } from "@toyart/style";
import {
  channelOffsets,
  createLinearRgb,
  createOklab,
  type LinearRgb,
  luminance,
  normalizeBrightest,
  type OklabColor,
  readLinearRgb,
  readOklab,
  smoothstep,
} from "./style_vector_reads.ts";

/** OKLab lightness contrast pivots around (mid-grey). */
export const CONTRAST_PIVOT_L = 0.6;
/** Below this OKLab lightness the floor toe compresses (continuous at the knee). */
export const FLOOR_KNEE_L = 0.3;
/** The darkest OKLab lightness the toe outputs (art-style checklist item 4). */
export const FLOOR_MIN_L = 0.22;
/** Grain updates at 24 fps of Tick time (principles.md §8). */
export const GRAIN_FPS = 24;
/** Grain seed multiplier of the pixel row (§8.1 implementation note). */
export const GRAIN_ROW_STRIDE = 4099;
/** Grain seed multiplier of the grain frame `floor(tickTime · 24)`. */
export const GRAIN_FRAME_STRIDE = 7919;

/** Everything stages 8–11 read per Frame. */
export interface GradeParams {
  /** Linear multiplier from post.grade.temperature (luminance-preserving). */
  readonly temperatureScale: LinearRgb;
  /** Linear post.grade.lift color. */
  readonly liftColor: LinearRgb;
  liftAmount: number;
  /** Linear multiplier `mix(1, gain / max3(gain), gainAmount)`. */
  readonly gainScale: LinearRgb;
  /** OKLab chroma scale (post.grade.saturation). */
  saturation: number;
  /** OKLab lightness contrast around L 0.6 (post.grade.contrast). */
  contrast: number;
  vignetteIntensity: number;
  vignetteSmoothness: number;
  /** OKLab post.vignette.color (ink, not black). */
  readonly vignetteLab: OklabColor;
  /** OKLab lightness grain amplitude (post.grain; 0 = off). */
  grain: number;
}

const OFFSETS = channelOffsets({
  temperature: "post.grade.temperature",
  lift: "post.grade.lift",
  liftAmount: "post.grade.liftAmount",
  gain: "post.grade.gain",
  gainAmount: "post.grade.gainAmount",
  saturation: "post.grade.saturation",
  contrast: "post.grade.contrast",
  vignetteIntensity: "post.vignette.intensity",
  vignetteSmoothness: "post.vignette.smoothness",
  vignetteColor: "post.vignette.color",
  grain: "post.grain",
});

/** Fresh parameters: a neutral grade (setup only). */
export function createGradeParams(): GradeParams {
  return {
    temperatureScale: createLinearRgb(1, 1, 1),
    liftColor: createLinearRgb(1, 1, 1),
    liftAmount: 0,
    gainScale: createLinearRgb(1, 1, 1),
    saturation: 1,
    contrast: 1,
    vignetteIntensity: 0,
    vignetteSmoothness: 0.5,
    vignetteLab: createOklab(0.3, 0, 0),
    grain: 0,
  };
}

const gainScratch = createLinearRgb();

/** Fills `out` from the Frame's Style Vector. Allocation-free. */
export function gradeParamsFromVector(
  vector: Readonly<Float64Array>,
  out: GradeParams,
): GradeParams {
  temperatureScale(vector[OFFSETS.temperature], out.temperatureScale);
  readLinearRgb(vector, OFFSETS.lift, out.liftColor);
  out.liftAmount = vector[OFFSETS.liftAmount];
  normalizeBrightest(readLinearRgb(vector, OFFSETS.gain, gainScratch));
  const gainAmount = vector[OFFSETS.gainAmount];
  out.gainScale.r = 1 + (gainScratch.r - 1) * gainAmount;
  out.gainScale.g = 1 + (gainScratch.g - 1) * gainAmount;
  out.gainScale.b = 1 + (gainScratch.b - 1) * gainAmount;
  out.saturation = vector[OFFSETS.saturation];
  out.contrast = vector[OFFSETS.contrast];
  out.vignetteIntensity = vector[OFFSETS.vignetteIntensity];
  out.vignetteSmoothness = vector[OFFSETS.vignetteSmoothness];
  readOklab(vector, OFFSETS.vignetteColor, out.vignetteLab);
  out.grain = vector[OFFSETS.grain];
  return out;
}

/** `w / luminance(w)` with `w = (1 + t, 1, 1 − t)`: warms (t > 0) without changing luminance. */
export function temperatureScale(temperature: number, out: LinearRgb): LinearRgb {
  const r = 1 + temperature;
  const b = 1 - temperature;
  const lum = luminance(r, 1, b);
  out.r = r / lum;
  out.g = 1 / lum;
  out.b = b / lum;
  return out;
}

/**
 * The floor toe: continuous at L 0.30, maps L 0 (and anything below, which contrast and grain can
 * produce) to 0.22, identity above the knee.
 */
export function floorToe(lightness: number): number {
  return lightness < FLOOR_KNEE_L
    ? FLOOR_MIN_L + Math.max(lightness, 0) * ((FLOOR_KNEE_L - FLOOR_MIN_L) / FLOOR_KNEE_L)
    : lightness;
}

/**
 * Vignette mask at screen position (u, v) (0..1, y = 0 at the top):
 * `smoothstep(1 − smoothness, 1, 1.414 · length((uv − 0.5) · vec2(aspect, 1)))`.
 */
export function vignetteMask(u: number, v: number, aspect: number, smoothness: number): number {
  const distance = 1.414 * Math.hypot((u - 0.5) * aspect, v - 0.5);
  return smoothstep(1 - smoothness, 1, distance);
}

/**
 * The unsigned 32-bit grain seed of pixel (x, y) in grain frame `floor(tickTime · 24)`, as the
 * graph computes it: `x + y · 4099 + frame · 7919` in integer math, wrapping mod 2^32. Every pixel
 * of a row keeps its own seed however long a session runs (float math would merge neighbours
 * after about 90 s of Tick time).
 */
export function grainSeed(x: number, y: number, frame: number): number {
  return (x + Math.imul(y, GRAIN_ROW_STRIDE) + Math.imul(frame, GRAIN_FRAME_STRIDE)) >>> 0;
}

/**
 * The grain offset for a hash value in 0..1: `(hash − 0.5) · grain`. The graph hashes
 * {@link grainSeed}; this mirror takes the hash result.
 */
export function grainOffset(hash01: number, grain: number): number {
  return (hash01 - 0.5) * grain;
}

const labScratch = new Float64Array(3);
const rgbScratch = new Float64Array(3);

/**
 * CPU mirror of stages 8–11 for one sRGB-encoded pixel (0..1 per channel) into `out`
 * (sRGB-encoded, clamped 0..1). `mask` is {@link vignetteMask}, `grain` is {@link grainOffset}.
 */
export function gradePixel(
  encoded: Readonly<LinearRgb>,
  params: Readonly<GradeParams>,
  mask: number,
  grain: number,
  out: LinearRgb,
): LinearRgb {
  const t = params.temperatureScale;
  let r = srgbToLinear(encoded.r) * t.r;
  let g = srgbToLinear(encoded.g) * t.g;
  let b = srgbToLinear(encoded.b) * t.b;
  const lift = params.liftAmount * (1 - luminance(r, g, b));
  r += (params.liftColor.r - r) * lift;
  g += (params.liftColor.g - g) * lift;
  b += (params.liftColor.b - b) * lift;
  r *= params.gainScale.r;
  g *= params.gainScale.g;
  b *= params.gainScale.b;
  linearSrgbToOklab(Math.max(r, 0), Math.max(g, 0), Math.max(b, 0), labScratch);
  let l = CONTRAST_PIVOT_L + (labScratch[0] - CONTRAST_PIVOT_L) * params.contrast;
  let a = labScratch[1] * params.saturation;
  let bb = labScratch[2] * params.saturation;
  const vignette = params.vignetteIntensity * mask;
  l += (params.vignetteLab.l - l) * vignette;
  a += (params.vignetteLab.a - a) * vignette;
  bb += (params.vignetteLab.b - bb) * vignette;
  l = floorToe(l + grain);
  oklabToLinearSrgb(l, a, bb, rgbScratch);
  out.r = linearToSrgb(clamp01(rgbScratch[0]));
  out.g = linearToSrgb(clamp01(rgbScratch[1]));
  out.b = linearToSrgb(clamp01(rgbScratch[2]));
  return out;
}

/**
 * CPU mirror of three.js `neutralToneMapping(color, 1)` (stage 5; Khronos PBR Neutral), linear in
 * and out, into `out`.
 */
export function neutralToneMap(color: Readonly<LinearRgb>, out: LinearRgb): LinearRgb {
  const startCompression = 0.8 - 0.04;
  const desaturation = 0.15;
  let r = color.r;
  let g = color.g;
  let b = color.b;
  const x = Math.min(r, g, b);
  const offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  r -= offset;
  g -= offset;
  b -= offset;
  const peak = Math.max(r, g, b);
  if (peak < startCompression) {
    out.r = r;
    out.g = g;
    out.b = b;
    return out;
  }
  const d = 1 - startCompression;
  const newPeak = 1 - (d * d) / (peak + d - startCompression);
  const scale = newPeak / peak;
  r *= scale;
  g *= scale;
  b *= scale;
  const mixAmount = 1 - 1 / (desaturation * (peak - newPeak) + 1);
  out.r = r + (newPeak - r) * mixAmount;
  out.g = g + (newPeak - g) * mixAmount;
  out.b = b + (newPeak - b) * mixAmount;
  return out;
}

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}
