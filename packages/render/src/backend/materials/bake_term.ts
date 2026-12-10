/**
 * The Texture Bake term of the toy material (M21 contract §11.2, PROC-33): the pattern-scale bake
 * of the Material Family (or of the mesh part) sampled in metre uv and applied as an OKLab
 * lightness change, a normal perturbation and a roughness change, each × its style strength.
 *
 * Sampling: triplanar over the object-space position in metres (`local × modelScale`, so 1 uv =
 * 1 m as generated meshes are authored), × `bakeFrequency` (1 / tileM). The `full` class blends
 * three taps by the object normal; `lite` takes the one tap of the dominant axis and skips the
 * normal. Every non-particle graph samples `bakeMap` (the neutral 1×1 texture decodes to exactly
 * zero), so a bake changes a texture binding and uniforms, never a graph (I2, I3).
 *
 * Channels (`bakes/bake_textures.ts`): R albedo variation, G/B the height gradient along the
 * tap's u/v, A cavity (1 = open).
 *
 * @module
 */

import type { TslNode } from "../three_types.ts";
import { BAKE_NEUTRAL_VALUE } from "../bakes/bake_textures.ts";
import type { MaterialTermContext } from "./material_terms.ts";

/** A bake's contribution to the toy graph; null = none. */
export interface BakeTerm {
  /** Added to the OKLab lightness of the base color. */
  readonly albedoL: TslNode | null;
  /** A perturbed normal (view space); null keeps the detail recipe's normal. */
  readonly normal: TslNode | null;
  /** Added to the material roughness. */
  readonly roughness: TslNode | null;
}

/** The surface a bake is sampled on. */
export interface BakeSurface {
  /** Object-space position in metres. */
  readonly position: TslNode;
  /** The view-space normal the bake perturbs (the detail recipe's, or the shading normal). */
  readonly normal: TslNode;
}

/** The neutral bake term: no contribution. */
export const NEUTRAL_BAKE_TERM: BakeTerm = /* @__PURE__ */ Object.freeze({
  albedoL: null,
  normal: null,
  roughness: null,
});

/** OKLab lightness of full albedo variation at strength 1 (TUNED). */
export const BAKE_ALBEDO_L = 0.12;
/** OKLab lightness taken by a closed cavity at strength 1 (TUNED). */
export const BAKE_CAVITY_L = 0.08;
/** Roughness added by a closed cavity at strength 1 (TUNED). */
export const BAKE_CAVITY_ROUGHNESS = 0.15;
/** Sharpness of the triplanar blend. */
const TRIPLANAR_POWER = 4;

/** The bake term of one toy graph. */
export function bakeTerm(context: MaterialTermContext, surface: BakeSurface): BakeTerm {
  const { key, material: m, tsl } = context;
  if (key.kind.startsWith("particle")) return NEUTRAL_BAKE_TERM;
  const { select, vec3, vec4 } = tsl;
  const p = surface.position.mul(m.bakeFrequency);
  const n = tsl.normalLocal;
  const weights = n.abs().pow(TRIPLANAR_POWER);
  const w = weights.div(weights.x.add(weights.y).add(weights.z).max(1e-4));
  // u/v per projection: X → (z, y), Y → (x, z), Z → (x, y).
  const uvX = tsl.vec2(p.z, p.y);
  const uvY = tsl.vec2(p.x, p.z);
  const uvZ = tsl.vec2(p.x, p.y);

  let texel: TslNode;
  let gradient: TslNode | null = null;
  if (key.materialClass === "lite") {
    const xDominant = w.x.greaterThan(w.y.max(w.z));
    const yDominant = w.y.greaterThan(w.z);
    texel = m.bakeMap.sample(select(xDominant, uvX, select(yDominant, uvY, uvZ)));
  } else {
    const tx = m.bakeMap.sample(uvX);
    const ty = m.bakeMap.sample(uvY);
    const tz = m.bakeMap.sample(uvZ);
    texel = tx.mul(w.x).add(ty.mul(w.y)).add(tz.mul(w.z));
    const g = (t: TslNode) => vec3(BAKE_NEUTRAL_VALUE).sub(t.xyz).mul(2); // y, z = gradient
    const gx = g(tx);
    const gy = g(ty);
    const gz = g(tz);
    // Each tap's (du, dv) along its object axes, weighted: the object-space surface gradient.
    gradient = vec3(0, gx.z, gx.y).mul(w.x)
      .add(vec3(gy.y, 0, gy.z).mul(w.y))
      .add(vec3(gz.y, gz.z, 0).mul(w.z));
  }

  const variation = texel.x.sub(BAKE_NEUTRAL_VALUE).mul(2);
  const closed = texel.w.oneMinus();
  const albedoL = variation.mul(BAKE_ALBEDO_L).sub(closed.mul(BAKE_CAVITY_L)).mul(m.bakeStrength);
  const roughness = closed.mul(BAKE_CAVITY_ROUGHNESS).mul(m.bakeStrength);
  if (gradient === null) return { albedoL, normal: null, roughness };
  const world = tsl.modelNormalMatrix.mul(gradient);
  const view = tsl.cameraViewMatrix.mul(vec4(world, 0)).xyz;
  const normal = surface.normal.sub(view.mul(m.bakeNormalStrength)).normalize();
  return { albedoL, normal, roughness };
}
