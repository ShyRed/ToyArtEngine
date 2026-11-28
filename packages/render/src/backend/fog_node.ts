/**
 * The fog (REN-22; M03 contract §7.6): one persistent `scene.fogNode`, set once per renderer and
 * never replaced (VERIFIED: replacing it rebuilds every lit material). Every style value is a
 * uniform written from `sky/fog_params.ts`; `maxOpacity` 0 means no fog without a rebuild.
 *
 * ```text
 * range  = smoothstep(near, far, viewDepth)
 * height = saturate(heightDensity · exp(−heightFalloff · (positionWorld.y − baseHeight)))
 * fog(color, saturate(max(range, height)) · maxOpacity)
 * ```
 *
 * Toy, hull, cutout and particle materials use fog; the sky and blob shadows do not.
 *
 * @module
 */

import type { FogParams } from "../sky/fog_params.ts";
import type { Color, Scene, ThreeModule } from "./three_types.ts";
import type { PostNode, PostTsl, PostUniform } from "./three_types_post.ts";

/** The fog's uniforms (one set per backend). */
export interface FogUniforms {
  readonly color: PostUniform<Color>;
  readonly near: PostUniform<number>;
  readonly far: PostUniform<number>;
  readonly maxOpacity: PostUniform<number>;
  readonly heightDensity: PostUniform<number>;
  readonly heightFalloff: PostUniform<number>;
  readonly baseHeight: PostUniform<number>;
}

/** Builds the fog graph (see the module doc). */
export function buildFogNode(tsl: PostTsl, u: FogUniforms): PostNode {
  const viewDepth = tsl.positionView.z.negate();
  const range = tsl.smoothstep(u.near, u.far, viewDepth);
  const height = u.heightDensity
    .mul(tsl.exp(u.heightFalloff.negate().mul(tsl.positionWorld.y.sub(u.baseHeight))))
    .saturate();
  const factor = tsl.max(range, height).saturate().mul(u.maxOpacity);
  return tsl.fog(u.color, factor);
}

/** The fog of one backend: its uniforms and the one fog node (set at construction). */
export class FogNode {
  readonly uniforms: FogUniforms;

  constructor(three: ThreeModule, scene: Scene) {
    const tsl = three.TSL as unknown as PostTsl;
    const number = (name: string, value: number) =>
      tsl.uniform(value).setName(`toyart_fog_${name}`);
    this.uniforms = {
      color: tsl.uniform(new three.Color("#ffffff")).setName("toyart_fog_color"),
      near: number("near", 100),
      far: number("far", 200),
      maxOpacity: number("maxOpacity", 0),
      heightDensity: number("heightDensity", 0),
      heightFalloff: number("heightFalloff", 1),
      baseHeight: number("baseHeight", 0),
    };
    scene.fogNode = buildFogNode(tsl, this.uniforms);
  }

  /** Writes this Frame's fog parameters (`.value` only). */
  apply(params: Readonly<FogParams>): void {
    const u = this.uniforms;
    u.color.value.r = params.color.r;
    u.color.value.g = params.color.g;
    u.color.value.b = params.color.b;
    u.near.value = params.near;
    u.far.value = params.far;
    u.maxOpacity.value = params.maxOpacity;
    u.heightDensity.value = params.heightDensity;
    u.heightFalloff.value = params.heightFalloff;
    u.baseHeight.value = params.baseHeight;
  }
}
