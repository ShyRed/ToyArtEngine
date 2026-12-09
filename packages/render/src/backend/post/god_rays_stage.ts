/**
 * The god-ray post stage (M21 contract §6.2, REN-34): between AO / edge ink and DoF on `high` and
 * `ultra`, a screen-space radial blur of a sky/sun occlusion mask toward the light's screen
 * position, tinted by `shafts.color` and weighted by uniforms (`strength × sunInView`). Absent from
 * graphs whose `PostStages.godRayResolution` is 0.
 *
 * ```text
 * mask(uv)  = sky(uv) · (1 − smoothstep(0, GLOW_RADIUS, |(uv − sun) · (aspect, 1)|))
 *             sky = the scene depth reaches the far plane          (at godRayResolution)
 * rays(uv)  = Σ_{i<32} mask(mix(uv, sun, length · i/32)) · decay^i / Σ decay^i
 * color    += shaftColor · rays · strength · GOD_RAY_GAIN · sunInView
 * ```
 *
 * Every input is a uniform of {@link GodRayUniforms} (one set per backend, written by the
 * environment member each Frame from the style and the camera, `god_rays_sun.ts`), so a Mood, a
 * camera move or `shafts.strength = 0` never rebuilds the graph (I2).
 *
 * - Implementation note (stream L, §0.1): three's `GodraysNode` ray-marches the shadow map of the
 *   light it traces, so it would tie god rays to the shadow mode (cascades, PCSS) and cost a
 *   march per pixel. The radial blur needs only the scene depth, works on both backends at half
 *   resolution, and its 32 taps are fixed at build time; it is the chosen design.
 *
 * @module
 */

import type { PostNode, PostTsl, PostUniform } from "../three_types_post.ts";
import type { PostUniforms } from "./post_uniforms.ts";

/** Taps of the radial blur (fixed at build time). */
export const GOD_RAY_SAMPLES = 32;
/** Radius of the sun glow in the mask, in screen heights (TUNED). */
export const GOD_RAY_GLOW_RADIUS = 0.6;
/** Brightness of the rays at `shafts.strength` 1 (TUNED). */
export const GOD_RAY_GAIN = 0.6;

/** What the god-ray stage reads. */
export interface GodRaysStageInput {
  readonly tsl: PostTsl;
  /** The scene colour after AO and edge ink. */
  readonly color: PostNode;
  /** The scene pass's view-space depth (sky where it reaches the far plane). */
  readonly viewZ: PostNode;
  readonly uniforms: PostUniforms;
  /** Resolution scale of the stage (`QualitySettings.godRayResolution`, > 0). */
  readonly resolution: number;
}

/** The god-ray stage's output colour and the nodes the pipeline disposes with it. */
export interface GodRaysStage {
  readonly color: PostNode;
  readonly disposables: readonly { dispose(): void }[];
}

/** The uniforms of the god-ray stage (one set per backend). */
export interface GodRayUniforms {
  /** The light's `screenUV` (y = 0 at the top). */
  readonly sunX: PostUniform<number>;
  readonly sunY: PostUniform<number>;
  /** 0..1: the light in front of the camera and near the screen (`god_rays_sun.ts`). */
  readonly sunInView: PostUniform<number>;
  /** `shafts.strength` (0 = no rays). */
  readonly strength: PostUniform<number>;
  readonly decay: PostUniform<number>;
  /** Blur length as a fraction of the way to the light. */
  readonly length: PostUniform<number>;
  /** Linear `shafts.color`. */
  readonly colorR: PostUniform<number>;
  readonly colorG: PostUniform<number>;
  readonly colorB: PostUniform<number>;
  /** The camera's far plane, m (the depth the sky sits at). */
  readonly farPlane: PostUniform<number>;
}

const byPostUniforms = new WeakMap<PostUniforms, GodRayUniforms>();

/** The god-ray uniforms that belong to `uniforms` (created on the first call). */
export function godRayUniformsOf(tsl: PostTsl, uniforms: PostUniforms): GodRayUniforms {
  let rays = byPostUniforms.get(uniforms);
  if (rays === undefined) {
    const number = (name: string, value: number) =>
      tsl.uniform(value).setName(`toyart_godRays_${name}`);
    rays = {
      sunX: number("sunX", 0.5),
      sunY: number("sunY", 0.5),
      sunInView: number("sunInView", 0),
      strength: number("strength", 0),
      decay: number("decay", 0.95),
      length: number("length", 0.5),
      colorR: number("colorR", 1),
      colorG: number("colorG", 1),
      colorB: number("colorB", 1),
      farPlane: number("farPlane", 1000),
    };
    byPostUniforms.set(uniforms, rays);
  }
  return rays;
}

/** A render-to-texture node (three 0.187 `RTTNode`, the members used here). */
interface MaskTexture extends PostNode {
  sample(uv: PostNode): PostNode;
  setResolutionScale(scale: number): MaskTexture;
  dispose(): void;
}

/** Builds the god-ray stage (see the module doc). */
export function buildGodRaysStage(input: GodRaysStageInput): GodRaysStage {
  const { tsl, color } = input;
  const u = godRayUniformsOf(tsl, input.uniforms);
  const sun = tsl.vec2(u.sunX, u.sunY);
  const sky = tsl.step(u.farPlane.mul(0.999), input.viewZ.negate());
  const aspect = tsl.screenSize.x.div(tsl.screenSize.y);
  const offset = tsl.screenUV.sub(sun).mul(tsl.vec2(aspect, 1));
  const glow = tsl.smoothstep(0, GOD_RAY_GLOW_RADIUS, tsl.length(offset)).oneMinus();
  const maskValue = sky.mul(glow);
  const mask = tsl.convertToTexture(tsl.vec4(maskValue, maskValue, maskValue, 1)) as MaskTexture;
  mask.setResolutionScale(input.resolution);

  let sum: PostNode = tsl.float(0);
  let weights: PostNode = tsl.float(0);
  for (let i = 0; i < GOD_RAY_SAMPLES; i++) {
    const along = u.length.mul(i / GOD_RAY_SAMPLES);
    const uv = tsl.mix(tsl.screenUV, sun, along);
    const weight = u.decay.pow(i);
    sum = sum.add(mask.sample(uv).x.mul(weight));
    weights = weights.add(weight);
  }
  const rays = sum.div(tsl.max(weights, 1e-4));
  const tint = tsl.vec3(u.colorR, u.colorG, u.colorB);
  const added = tint.mul(rays).mul(u.strength).mul(u.sunInView).mul(GOD_RAY_GAIN);
  return { color: tsl.vec4(color.rgb.add(added), color.a), disposables: [mask] };
}
