/**
 * Post stage 4, bloom (M03 contract §8.1; `medium`/`high` only): blooms the `emissive` MRT channel
 * only (the toy emissive term, glints, emissive particles), so lit highlights never double-bloom
 * and the DoF blur cannot smear into the glow. Strength (× `w(post.bloom.enabled)`), radius and
 * threshold are uniforms; the resolution scale is fixed per Quality Preset.
 *
 * @module
 */

import type { BloomNode, PassNode, PostAddons, PostNode, PostTsl } from "../three_types_post.ts";
import type { PostUniforms } from "./post_uniforms.ts";

/** The bloom stage's output and its node (disposed with the pipeline). */
export interface BloomStage {
  readonly color: PostNode;
  readonly bloomNode: BloomNode;
}

/** Builds stage 4: `color + bloom(emissive)`. */
export function buildBloomStage(
  tsl: PostTsl,
  addons: Pick<PostAddons, "bloom">,
  scenePass: PassNode,
  color: PostNode,
  uniforms: PostUniforms,
  resolutionScale: number,
): BloomStage {
  const bloomNode = addons.bloom(
    scenePass.getTextureNode("emissive"),
    uniforms.bloomStrength,
    uniforms.bloomRadius,
    uniforms.bloomThreshold,
  );
  bloomNode.setResolutionScale(resolutionScale);
  return { color: tsl.vec4(color.rgb.add(bloomNode.rgb), 1), bloomNode };
}
