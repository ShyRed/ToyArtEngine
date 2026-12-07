/**
 * Post stages 5, 6 and 8–11 (M03 contract §8.1): Neutral tone mapping (TSL, manual, exposure 1),
 * sRGB encode, then grade (temperature, lift, gain in linear; saturation and contrast in OKLab
 * around L 0.6), vignette toward ink in OKLab, Tick-seeded grain on OKLab L at 24 fps, and the L
 * floor toe (darkest L 0.22, checklist item 4), back to sRGB-encoded, clamped 0..1. FXAA (stage 7)
 * runs between the encode and the grade (`fxaa_stage.ts`). Mirrored on the CPU by
 * `post/grade_params.ts` `neutralToneMap` and `gradePixel` (tested there).
 *
 * Since M18 (§13.7) every graph also carries the Screen Flash (mixed in linear after the gain) and
 * the Luminance Guard (on OKLab L before the floor toe), both driven by uniforms only.
 *
 * Every time input comes from the Tick time uniform (U6): no TSL `time`, no `FilmNode`.
 *
 * @module
 */

import {
  CONTRAST_PIVOT_L,
  FLOOR_KNEE_L,
  FLOOR_MIN_L,
  GRAIN_FPS,
  GRAIN_FRAME_STRIDE,
  GRAIN_ROW_STRIDE,
} from "../../post/grade_params.ts";
import type { PostInput, PostNode, PostTsl } from "../three_types_post.ts";
import type { PostUniforms } from "./post_uniforms.ts";

/** Constants the encode stage needs from the three module. */
export interface EncodeConstants {
  readonly NoToneMapping: number;
  readonly SRGBColorSpace: string;
}

/** Stages 5 and 6: `renderOutput(neutralToneMapping(c, 1), NoToneMapping, SRGBColorSpace)`. */
export function buildToneMapAndEncode(
  tsl: PostTsl,
  constants: EncodeConstants,
  color: PostNode,
): PostNode {
  const mapped = tsl.neutralToneMapping(color.rgb, 1);
  return tsl.renderOutput(tsl.vec4(mapped, 1), constants.NoToneMapping, constants.SRGBColorSpace);
}

/** Linear sRGB → OKLab (Björn Ottosson; the same matrices as `@toyart/style` `oklab.ts`). */
export function linearToOklabNode(tsl: PostTsl, rgb: PostNode): PostNode {
  const l = tsl.cbrt(tsl.dot(rgb, tsl.vec3(0.4122214708, 0.5363325363, 0.0514459929)));
  const m = tsl.cbrt(tsl.dot(rgb, tsl.vec3(0.2119034982, 0.6806995451, 0.1073969566)));
  const s = tsl.cbrt(tsl.dot(rgb, tsl.vec3(0.0883024619, 0.2817188376, 0.6299787005)));
  const lms = tsl.vec3(l, m, s);
  return tsl.vec3(
    tsl.dot(lms, tsl.vec3(0.2104542553, 0.793617785, -0.0040720468)),
    tsl.dot(lms, tsl.vec3(1.9779984951, -2.428592205, 0.4505937099)),
    tsl.dot(lms, tsl.vec3(0.0259040371, 0.7827717662, -0.808675766)),
  );
}

/** OKLab → linear sRGB (unclamped). */
export function oklabToLinearNode(tsl: PostTsl, lab: PostNode): PostNode {
  const cube = (value: PostNode) => value.mul(value).mul(value);
  const l = cube(tsl.dot(lab, tsl.vec3(1, 0.3963377774, 0.2158037573)));
  const m = cube(tsl.dot(lab, tsl.vec3(1, -0.1055613458, -0.0638541728)));
  const s = cube(tsl.dot(lab, tsl.vec3(1, -0.0894841775, -1.291485548)));
  const lms = tsl.vec3(l, m, s);
  return tsl.vec3(
    tsl.dot(lms, tsl.vec3(4.0767416621, -3.3077115913, 0.2309699292)),
    tsl.dot(lms, tsl.vec3(-1.2684380046, 2.6097574011, -0.3413193965)),
    tsl.dot(lms, tsl.vec3(-0.0041960863, -0.7034186147, 1.707614701)),
  );
}

/** Stages 8–11 on the sRGB-encoded `encoded` color; returns the final sRGB-encoded vec4. */
export function buildGradeStage(
  tsl: PostTsl,
  encoded: PostNode,
  uniforms: PostUniforms,
  tickTime: PostInput,
): PostNode {
  const u = uniforms;
  // Stage 8, linear part: temperature (luminance-preserving), lift, gain.
  let linear = tsl.sRGBTransferEOTF(encoded.rgb).mul(u.temperatureScale);
  linear = tsl.mix(linear, u.liftColor, u.liftAmount.mul(tsl.luminance(linear).oneMinus()));
  linear = linear.mul(u.gainScale);
  // M18 §13.7: the Screen Flash, mixed in linear before the OKLab part (uniforms only).
  linear = tsl.mix(linear, u.flashColor, u.flashAlpha);
  // Stage 8, OKLab part: saturation scales chroma, contrast pivots lightness around mid-grey.
  const lab = linearToOklabNode(tsl, tsl.max(linear, tsl.vec3(0, 0, 0)));
  let lightness = lab.x.sub(CONTRAST_PIVOT_L).mul(u.contrast).add(CONTRAST_PIVOT_L);
  let chroma = lab.yz.mul(u.saturation);
  // Stage 9: vignette toward ink in OKLab.
  const aspect = tsl.screenSize.x.div(tsl.screenSize.y);
  const centered = tsl.screenUV.sub(0.5).mul(tsl.vec2(aspect, 1));
  const distance = tsl.length(centered).mul(1.414);
  const vignette = tsl.smoothstep(u.vignetteSmoothness.oneMinus(), 1, distance).mul(
    u.vignetteIntensity,
  );
  lightness = tsl.mix(lightness, u.vignetteLab.x, vignette);
  chroma = tsl.mix(chroma, u.vignetteLab.yz, vignette);
  // Stage 10: grain on OKLab L, new pattern 24 times per second of Tick time.
  // The seed is unsigned integer math (wraps mod 2^32, like grainSeed): in float32 the sum loses
  // its low bits after about 90 s of Tick time and neighbouring pixels would share a seed.
  const frame = tsl.floor(tsl.float(tickTime).mul(GRAIN_FPS)).toUint();
  const pixel = tsl.floor(tsl.screenCoordinate);
  const seed = pixel.x.toUint()
    .add(pixel.y.toUint().mul(tsl.uint(GRAIN_ROW_STRIDE)))
    .add(frame.mul(tsl.uint(GRAIN_FRAME_STRIDE)));
  lightness = lightness.add(tsl.hash(seed).sub(0.5).mul(u.grain));
  // M18 §13.7: the Luminance Guard pulls L down to its ceiling while engaged (weight 0 = off).
  lightness = guardLightness(tsl, lightness, uniforms);
  // Stage 11: the floor toe, continuous at L 0.30, L <= 0 → 0.22 (contrast and grain can go below 0).
  const toe = tsl.max(lightness, 0).mul((FLOOR_KNEE_L - FLOOR_MIN_L) / FLOOR_KNEE_L).add(
    FLOOR_MIN_L,
  );
  lightness = tsl.select(lightness.lessThan(FLOOR_KNEE_L), toe, lightness);
  const rgb = oklabToLinearNode(tsl, tsl.vec3(lightness, chroma)).saturate();
  return tsl.vec4(tsl.sRGBTransferOETF(rgb), 1);
}

/**
 * The Luminance Guard on an OKLab lightness (M18 §13.7): `mix(L, min(L, ceiling), weight)`. The
 * luminance probe applies the same formula to measure the guarded output.
 */
export function guardLightness(
  tsl: PostTsl,
  lightness: PostNode,
  uniforms: Pick<PostUniforms, "guardWeight" | "guardCeiling">,
): PostNode {
  return tsl.mix(lightness, tsl.min(lightness, uniforms.guardCeiling), uniforms.guardWeight);
}
