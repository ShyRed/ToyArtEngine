/**
 * The PCSS shadow filter of `ultra` (REN-36; M21 contract §8.1): a TSL filter for
 * `LightShadow.filterNode` whose penumbra widens with the distance between blocker and receiver,
 * so contact shadows stay crisp and long shadows soften. Light size: `softnessTexels × 0.5` texels
 * (the shadow's `radius`, written from style every Frame through a reference uniform).
 *
 * 1. Blocker search: {@link PCSS_BLOCKER_SAMPLES} Vogel-disk taps over the search region. Each tap
 *    compares at the receiver depth (any blocker) and at the receiver depth moved
 *    {@link PCSS_BLOCKER_GAP_M} toward the light (a blocker that far away); their ratio says how
 *    much of the occlusion comes from distant blockers.
 * 2. Filter: {@link PCSS_FILTER_SAMPLES} Vogel-disk compare taps over a radius from 1 texel (all
 *    blockers near) to `lightSize × PCSS_SPREAD` texels (all blockers far).
 *
 * - Implementation note (stream I): the blocker search compares instead of reading raw depth. The
 *   shadow map is a comparison depth texture; reading it raw is undefined on WebGL2
 *   (`TEXTURE_COMPARE_MODE` with a non-shadow sampler), so the average blocker depth of classic
 *   PCSS is replaced by the two-depth estimate above. Same tap budget, same look on both backends.
 *
 * The pattern is rotated per pixel by interleaved gradient noise of the screen position (no time
 * input, so captures stay deterministic).
 *
 * @module
 */

import { PCSS_BLOCKER_SAMPLES, PCSS_FILTER_SAMPLES } from "../../shadows/shadow_mode.ts";
import type { ThreeModule } from "../three_types.ts";

/** Gap toward the light beyond which a blocker counts as far from the receiver, metres (TUNED). */
export const PCSS_BLOCKER_GAP_M = 0.6;
/** Widest penumbra in light sizes (TUNED). */
export const PCSS_SPREAD = 4;

/** A loosely typed TSL node (the filter uses members the typed subsets do not list). */
interface Node {
  readonly x: Node;
  readonly y: Node;
  readonly z: Node;
  readonly xy: Node;
  add(...values: unknown[]): Node;
  sub(...values: unknown[]): Node;
  mul(...values: unknown[]): Node;
  div(...values: unknown[]): Node;
  max(value: unknown): Node;
  oneMinus(): Node;
  compare(value: unknown): Node;
  depth(layer: unknown): Node;
  setGroup(group: unknown): Node;
}

/** The TSL members the filter uses. */
interface FilterTsl {
  Fn(
    callback: (
      inputs: FilterInputs,
      builder: { readonly renderer: { readonly reversedDepthBuffer?: boolean } },
    ) => Node,
  ): unknown;
  texture(value: unknown, uv?: unknown): Node;
  reference(name: string, type: string, object: unknown): Node;
  vec2(x: unknown, y?: unknown): Node;
  float(value: number): Node;
  mix(a: unknown, b: unknown, t: unknown): Node;
  max(a: unknown, b: unknown): Node;
  interleavedGradientNoise(position: unknown): Node;
  vogelDiskSample(index: unknown, count: unknown, phi: unknown): Node;
  readonly screenCoordinate: Node;
  readonly renderGroup: unknown;
}

/** What three passes a shadow filter (`ShadowNode.setupShadowFilter`, three 0.187). */
interface FilterInputs {
  readonly depthTexture: { readonly isArrayTexture?: boolean };
  readonly shadowCoord: Node;
  readonly shadow: unknown;
  readonly depthLayer: unknown;
}

/** Creates the PCSS filter node (one per renderer; every shadow reads its own uniforms). */
export function createPcssFilter(three: ThreeModule): unknown {
  const tsl = three.TSL as unknown as FilterTsl;
  return tsl.Fn(({ depthTexture, shadowCoord, shadow, depthLayer }, builder) => {
    const compare = (uv: Node, depth: Node): Node => {
      let sample = tsl.texture(depthTexture, uv);
      if (depthTexture.isArrayTexture === true) sample = sample.depth(depthLayer);
      return sample.compare(depth);
    };
    const mapSize = tsl.reference("mapSize", "vec2", shadow).setGroup(tsl.renderGroup);
    const radius = tsl.reference("radius", "float", shadow).setGroup(tsl.renderGroup);
    const near = tsl.reference("camera.near", "float", shadow).setGroup(tsl.renderGroup);
    const far = tsl.reference("camera.far", "float", shadow).setGroup(tsl.renderGroup);
    const texel = tsl.vec2(1).div(mapSize);
    const lightSize = tsl.max(radius.mul(0.5), 1); // texels
    const phi = tsl.interleavedGradientNoise(tsl.screenCoordinate.xy).mul(6.28318530718);
    const z = shadowCoord.z;
    // The orthographic shadow camera maps [near, far] linearly onto depth [0, 1].
    const gap = tsl.float(PCSS_BLOCKER_GAP_M).div(far.sub(near).max(1e-3));
    const farDepth = builder.renderer.reversedDepthBuffer === true ? z.add(gap) : z.sub(gap);

    const search = texel.mul(lightSize.mul(PCSS_SPREAD));
    let anyBlocked: Node = tsl.float(0);
    let farBlocked: Node = tsl.float(0);
    for (let index = 0; index < PCSS_BLOCKER_SAMPLES; index++) {
      const uv = shadowCoord.xy.add(
        tsl.vogelDiskSample(index, PCSS_BLOCKER_SAMPLES, phi).mul(search),
      );
      anyBlocked = anyBlocked.add(compare(uv, z).oneMinus());
      farBlocked = farBlocked.add(compare(uv, farDepth).oneMinus());
    }
    const farShare = farBlocked.div(tsl.max(anyBlocked, 1e-3));
    const filterTexels = tsl.mix(1, lightSize.mul(PCSS_SPREAD), farShare);
    const filterRadius = texel.mul(filterTexels);

    let lit: Node = tsl.float(0);
    for (let index = 0; index < PCSS_FILTER_SAMPLES; index++) {
      const uv = shadowCoord.xy.add(
        tsl.vogelDiskSample(index, PCSS_FILTER_SAMPLES, phi).mul(filterRadius),
      );
      lit = lit.add(compare(uv, z));
    }
    return lit.mul(1 / PCSS_FILTER_SAMPLES);
  });
}
