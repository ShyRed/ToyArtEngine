/**
 * The shared toy uniforms: one set per backend, in the shared uniform group `toyartStyle` (M03
 * contract §6.2). `style_uniforms.ts` writes them from the interpolated Style Vector every Frame the
 * style moves; every toy graph reads them, so a style change is a value write, never a build (U1).
 *
 * @module
 */

import type { Color, ThreeModule, TslUniform, TslUniformGroup } from "../three_types.ts";

/** The shared uniform group name (one per backend). */
export const TOY_UNIFORM_GROUP = "toyartStyle";

/** The shared toy uniforms (one set per backend). */
export interface ToySharedUniforms {
  readonly group: TslUniformGroup;
  /** w(shading.mode=toon): 0 = soft, 1 = toon. */
  readonly toonMix: TslUniform<number>;
  /** `shading.wrap`: the wrap the toon bands were tuned on. */
  readonly shadingWrap: TslUniform<number>;
  readonly bandThresholds: readonly TslUniform<number>[];
  readonly bandValues: readonly TslUniform<number>[];
  readonly bandSoftness: TslUniform<number>;
  readonly specularThreshold: TslUniform<number>;
  readonly specularSoftness: TslUniform<number>;
  readonly specularIntensity: TslUniform<number>;
  /** Linear `palette.shadowTint` divided by its brightest channel (hue and chroma only). */
  readonly shadowTint: TslUniform<Color>;
  readonly shadowStrength: TslUniform<number>;
  readonly minBrightness: TslUniform<number>;
  readonly rimPower: TslUniform<number>;
  readonly rimIntensity: TslUniform<number>;
  /** Linear `rim.color`. */
  readonly rimColor: TslUniform<Color>;
  readonly rimMaskLow: TslUniform<number>;
  readonly rimMaskHigh: TslUniform<number>;
  readonly gradientTop: TslUniform<number>;
  readonly gradientBottom: TslUniform<number>;
  readonly gradientHueShiftDeg: TslUniform<number>;
  readonly edgeHighlight: TslUniform<number>;
  /** Linear `palette.horizon` (Parallax Layer tint target). */
  readonly horizon: TslUniform<Color>;
  /** Linear `palette.ink` (blob shadows, edge ink). */
  readonly ink: TslUniform<Color>;
  /** `toyart_tickTime` = (tick + alpha) · fixedDelta, the only time input of any shader (U6). */
  readonly tickTime: TslUniform<number>;
}

/** Creates the shared uniforms of one backend, all named `toyart_<name>`. */
export function createToySharedUniforms(three: ThreeModule): ToySharedUniforms {
  const { uniform, sharedUniformGroup } = three.TSL;
  const group = sharedUniformGroup(TOY_UNIFORM_GROUP);
  const number = (name: string, value: number) =>
    uniform(value).setGroup(group).setName(`toyart_${name}`);
  const color = (name: string) =>
    uniform(new three.Color("#ffffff")).setGroup(group).setName(`toyart_${name}`);
  return {
    group,
    toonMix: number("toonMix", 0),
    shadingWrap: number("shadingWrap", 0.3),
    bandThresholds: [0, 1, 2, 3].map((index) => number(`bandThreshold${index}`, 1)),
    bandValues: [0, 1, 2, 3, 4].map((index) => number(`bandValue${index}`, 1)),
    bandSoftness: number("bandSoftness", 1e-4),
    specularThreshold: number("specularThreshold", 1),
    specularSoftness: number("specularSoftness", 1e-4),
    specularIntensity: number("specularIntensity", 0),
    shadowTint: color("shadowTint"),
    shadowStrength: number("shadowStrength", 0),
    minBrightness: number("minBrightness", 0),
    rimPower: number("rimPower", 3),
    rimIntensity: number("rimIntensity", 0),
    rimColor: color("rimColor"),
    rimMaskLow: number("rimMaskLow", -0.2),
    rimMaskHigh: number("rimMaskHigh", 0.4),
    gradientTop: number("gradientTop", 0),
    gradientBottom: number("gradientBottom", 0),
    gradientHueShiftDeg: number("gradientHueShiftDeg", 0),
    edgeHighlight: number("edgeHighlight", 0),
    horizon: color("horizon"),
    ink: color("ink"),
    tickTime: number("tickTime", 0),
  };
}

/** Scales a linear color so its brightest channel is 1 (hue and chroma only). */
export function normalizeToBrightestChannel(color: Color): void {
  const brightest = Math.max(color.r, color.g, color.b, 1e-6);
  color.r /= brightest;
  color.g /= brightest;
  color.b /= brightest;
}
