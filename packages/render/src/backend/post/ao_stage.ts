/**
 * Post stage 1, ambient occlusion (M03 contract §8.1; `medium`/`high` only): GTAO at half
 * resolution from the scene pass's depth and MRT view normal, tinted toward `aoTint` by
 * `aoStrength`, then floored against the `floor` MRT channel so cast shadow, blob shadow and AO
 * together never drop below `minBrightness` × the lit color (checklist item 5).
 *
 * ```text
 * ao' = 1 − aoIntensity · (1 − ao)
 * c  *= mix(1, aoTintNorm, aoStrength · w · (1 − ao'))
 * c   = max(c, floor)
 * ```
 *
 * Mirrored on the CPU by `post/post_params.ts` `aoComposite` (tested there).
 *
 * @module
 */

import { AO_RESOLUTION_SCALE } from "../../post/post_params.ts";
import type { AoNode, PassNode, PostAddons, PostNode, PostTsl } from "../three_types_post.ts";
import type { PostUniforms } from "./post_uniforms.ts";

/** The AO stage's output and the GTAO node whose radius is written per Frame. */
export interface AoStage {
  readonly color: PostNode;
  readonly aoNode: AoNode;
}

/**
 * Builds stage 1 on `color` (the scene pass output). `createAo` is the GTAO factory (the Deno GPU
 * harness replaces it with a pass-through, since naga rejects GTAO's WGSL, §16.1).
 */
export function buildAoStage(
  tsl: PostTsl,
  addons: Pick<PostAddons, "ao">,
  scenePass: PassNode,
  camera: unknown,
  color: PostNode,
  uniforms: PostUniforms,
  samples: number,
): AoStage {
  const aoNode = addons.ao(
    scenePass.getTextureNode("depth"),
    scenePass.getTextureNode("normal"),
    camera,
  );
  aoNode.resolutionScale = AO_RESOLUTION_SCALE;
  aoNode.useTemporalFiltering = false; // temporal filtering uses frameId: not deterministic (U6)
  aoNode.samples.value = samples; // build-time in GTAO: set once, never by style
  const ao = aoNode.getTextureNode().x;
  const occlusion = ao.oneMinus().mul(uniforms.aoIntensity); // 1 − ao'
  const amount = uniforms.aoStrength.mul(uniforms.aoWeight).mul(occlusion);
  const tinted = color.rgb.mul(tsl.mix(tsl.vec3(1, 1, 1), uniforms.aoTintNorm, amount));
  const floor = scenePass.getTextureNode("floor").rgb;
  return { color: tsl.vec4(tsl.max(tinted, floor), 1), aoNode };
}
