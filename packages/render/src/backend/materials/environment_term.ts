/**
 * The environment light term of the toy material (M21 contract §5.2, REN-33, ADR 0124): the SH
 * probe as diffuse irradiance and the PMREM'd environment map as glossy reflection, both weighted
 * by uniforms (`environment_uniforms.ts`), so the Mood, `renderer.environment.weight` and every
 * regeneration change values only (I2).
 *
 * ```text
 * probe(n)    = c0 + c1·y + c2·z + c3·x + c4·xy + c5·yz + c6·(3z² − 1) + c7·xz + c8·(x² − y²)
 * irradiance' = irradiance · max(1 − t, 0) + probe(n) · t          t = intensity × weight
 * reflection  = pmrem(reflect, roughness) · reflection × weight · specularWeight
 *               · mix(F_EDGE_MIN, 1, (1 − N·V)⁴) · mix(1, base, metalness)
 * ```
 *
 * `irradiance` is three's hemisphere + ambient light, so `t ≤ 1` is exactly
 * `mix(hemisphere + ambient, probe, t)` and `t = 0` is the M20 look; above 1 (the style allows up
 * to 2) the probe keeps adding. The `full` material class samples the PMREM at the family's
 * roughness; `lite` (Quality `environmentReflections: "single"`) reads one fixed level. Paper
 * Cutouts, particles and felt tufts take the probe for ambient only (no reflection); the unlit
 * water takes a hue tint from it ({@link probeTintNode}).
 *
 * - Implementation note (stream L): the probe and the reflection join the lighting model's
 *   `indirect` step (`toy_lighting_model.ts`) instead of the colour node, so they are lit like
 *   three's own hemisphere light and stay out of the direct-light shadow tint; {@link environmentTerm}
 *   (the colour-node seam) therefore stays neutral.
 *
 * @module
 */

import type { ThreeModule, Tsl, TslNode } from "../three_types.ts";
import {
  environmentThree,
  type EnvironmentUniforms,
  environmentUniformsOf,
} from "../environment/environment_uniforms.ts";
import type { MaterialTermContext } from "./material_terms.ts";
import type { ToyGraphKind } from "./toy_material.ts";

/** Roughness of the one PMREM level the `lite` class reads (TUNED). */
export const LITE_REFLECTION_ROUGHNESS = 0.6;
/** Reflection strength at normal incidence relative to grazing angles (TUNED). */
export const REFLECTION_FACING_WEIGHT = 0.25;
/** How far the water's colour takes the probe's hue at full diffuse weight (TUNED). */
export const WATER_PROBE_TINT = 0.35;

/** The environment light's contribution to the toy colour node; null = none. */
export interface EnvironmentTerm {
  /** Linear diffuse irradiance multiplied into the base color and added. */
  readonly diffuse: TslNode | null;
  /** Linear reflected radiance, added to the lit color. */
  readonly reflection: TslNode | null;
}

/** The neutral environment term: no contribution. */
export const NEUTRAL_ENVIRONMENT_TERM: EnvironmentTerm = /* @__PURE__ */ Object.freeze({
  diffuse: null,
  reflection: null,
});

/** The colour-node environment term: neutral (the light joins `indirect`, see the module doc). */
export function environmentTerm(_context: MaterialTermContext): EnvironmentTerm {
  return NEUTRAL_ENVIRONMENT_TERM;
}

/** True for the kinds that show environment reflections (meshes and generated content). */
export function reflectsEnvironment(kind: ToyGraphKind): boolean {
  return kind === "solid" || kind === "solidTextured" || kind === "placeholder" ||
    kind === "generated" || kind === "generatedInstanced";
}

/** The probe polynomial at world normal `n` (linear irradiance, already scaled for Lambert). */
export function probeIrradianceNode(tsl: Tsl, env: EnvironmentUniforms, n: TslNode): TslNode {
  const sh = env.sh;
  const x = n.x;
  const y = n.y;
  const z = n.z;
  return sh[0]
    .add(sh[1].mul(y))
    .add(sh[2].mul(z))
    .add(sh[3].mul(x))
    .add(sh[4].mul(x.mul(y)))
    .add(sh[5].mul(y.mul(z)))
    .add(sh[6].mul(z.mul(z).mul(3).sub(1)))
    .add(sh[7].mul(x.mul(z)))
    .add(sh[8].mul(x.mul(x).sub(y.mul(y))))
    .max(tsl.vec3(0));
}

/** `irradiance` (three's hemisphere + ambient) mixed toward the probe by the diffuse weight. */
export function environmentIrradianceNode(three: ThreeModule, irradiance: TslNode): TslNode {
  const tsl = three.TSL;
  const env = environmentUniformsOf(three);
  const t = env.diffuseWeight;
  return irradiance.mul(tsl.max(t.oneMinus(), 0))
    .add(probeIrradianceNode(tsl, env, tsl.normalWorld).mul(t));
}

/** What the reflection reads of the material being built. */
export interface ReflectionInputs {
  /** The family's roughness (after clearcoat), or null for the `lite` single lookup. */
  readonly roughness: TslNode | null;
  readonly specularWeight: TslNode;
  readonly metalness: TslNode;
  /** The base colour (metal tint). */
  readonly albedo: TslNode;
}

/** The glossy environment reflection (linear radiance) of one toy graph. */
export function environmentReflectionNode(three: ThreeModule, inputs: ReflectionInputs): TslNode {
  const tsl = three.TSL;
  const env = environmentUniformsOf(three);
  const envTsl = environmentThree(three).TSL;
  const level = inputs.roughness ?? tsl.float(LITE_REFLECTION_ROUGHNESS);
  const radiance = envTsl.pmremTexture(env.pmrem.texture, envTsl.reflectVector, level);
  const facing = tsl.normalView.dot(tsl.positionViewDirection).saturate().oneMinus();
  const fresnel = tsl.mix(REFLECTION_FACING_WEIGHT, 1, tsl.pow(facing, 4));
  const tint = tsl.mix(tsl.vec3(1), inputs.albedo, inputs.metalness);
  return radiance
    .mul(env.reflectionWeight)
    .mul(inputs.specularWeight)
    .mul(fresnel)
    .mul(tint);
}

/**
 * The probe's hue for unlit materials (water): the upward probe divided by its luminance, mixed
 * from white by `WATER_PROBE_TINT × diffuse weight`. Multiply a colour by it.
 */
export function probeTintNode(three: ThreeModule): TslNode {
  const tsl = three.TSL;
  const env = environmentUniformsOf(three);
  const up = probeIrradianceNode(tsl, env, tsl.vec3(0, 1, 0));
  const hue = up.div(tsl.max(tsl.luminance(up), 1e-3));
  return tsl.mix(tsl.vec3(1), hue, env.diffuseWeight.saturate().mul(WATER_PROBE_TINT));
}
