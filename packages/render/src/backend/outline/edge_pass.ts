/**
 * The screen-space edge ink of the `high` post graph (REN-09, M03 contract §7.2): stage 2 of the
 * post pipeline, from the MRT view-space normal and the linear depth at ±1 reference texel,
 *
 *   edge  = max(smoothstep(0.35, 0.45, 1 − dot(n, n_i)), smoothstep(0.015, 0.025, |Δz_i| / z · slope))
 *   slope = 1 / max(dot(n, viewDir), 0.25)          (no false edges on grazing ground planes)
 *   color = mix(color, ink, edge · weight)           weight = post.edgeWeight (post_params.ts)
 *
 * One reference texel is `max(1, H / 1080)` pixels: at least one real texel, and as wide on screen
 * at any resolution above the 1080 p reference. `weight` and `ink` are the post pipeline's shared
 * uniforms (`0.3 · w(outline.enabled) · w(outline.targets=environment)` and linear `palette.ink`),
 * so style only writes values. Both shipped presets weight it to 0: on `high` it is built but
 * invisible (its cost is a few taps in the composite). `viewDir` is the camera axis (view-space
 * +Z), exact enough at the presets' narrow fields of view. Depth differences are relative
 * (`|Δz| / z`).
 *
 * The neighbours are sampled by re-evaluating the normal and view-Z nodes with an offset UV (the
 * TSL `getUV` context that three's own bump mapping uses), so the stage needs no access to the
 * pass's private camera uniforms.
 *
 * @module
 */

import { REFERENCE_HEIGHT_PX } from "../../post/post_params.ts";
import type { EdgeInkStage } from "../post/post_pipeline.ts";
import type { PostNode, PostTsl } from "../three_types_post.ts";

/** The four neighbour directions the edge pass compares against the center. */
const NEIGHBOURS: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Creates the stage 2 builder the post pipeline calls for `high` graphs. */
export function createEdgeInkStage(tsl: PostTsl): EdgeInkStage {
  const { abs, dot, max, mix, smoothstep, vec2 } = tsl;
  return ({ color, normal, viewZ, weight, ink }) => {
    const texelPx = max(tsl.screenSize.y.div(REFERENCE_HEIGHT_PX), 1);
    const texel = vec2(texelPx, texelPx).div(tsl.screenSize);
    /** `node` evaluated with its textures sampled at the current UV plus `offset`. */
    const sampledAt = (node: PostNode, offset: PostNode): PostNode =>
      node.isolate().context({
        getUV: (texture: { readonly uvNode: PostNode | null }) =>
          (texture.uvNode ?? tsl.uv()).add(offset),
        forceUVContext: true,
      });

    const n = normal.xyz;
    const z = max(viewZ.negate(), 1e-4);
    const slope = tsl.float(1).div(max(n.z, 0.25));
    let edge: PostNode = tsl.float(0);
    for (const [dx, dy] of NEIGHBOURS) {
      const offset = texel.mul(vec2(dx, dy));
      const normalEdge = smoothstep(0.35, 0.45, dot(n, sampledAt(normal, offset).xyz).oneMinus());
      const depthDelta = abs(sampledAt(viewZ, offset).negate().sub(z)).div(z).mul(slope);
      edge = max(edge, max(normalEdge, smoothstep(0.015, 0.025, depthDelta)));
    }
    return tsl.vec4(mix(color.rgb, ink, edge.mul(weight)), 1);
  };
}
