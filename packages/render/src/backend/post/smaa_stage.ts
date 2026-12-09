/**
 * Post stage 7 as SMAA (M21 contract §7, REN-35, ADR 0129): where the scene pass cannot
 * multisample above `low` (medium on WebGL2, any `msaa4` level whose scene pass cannot
 * multisample), after the sRGB encode and before the grade, like FXAA. Absent from `low` graphs
 * (the mobile limit of two full-screen passes at `low` stands).
 *
 * three's `SMAANode` (SMAA 1x medium, colour edge detection) renders three passes (edges, blend
 * weights, neighbourhood blend) into half-float targets of the drawing-buffer size, before the
 * graph's own pass: two more full-screen passes than FXAA. It reads the sRGB-encoded colour, as
 * SMAA's reference implementation expects for its perceptual edge threshold (§0.1).
 *
 * - Implementation note (stream I): `SMAANode` decodes its area and search lookup textures in its
 *   constructor, so they are created once per SMAA graph (that is, once per Quality switch that
 *   builds one) and disposed with that graph, not once per renderer as §7 says. Sharing them would
 *   mean reaching into the addon's private texture uniforms; the cost is two small textures
 *   (160 × 560 and 64 × 16) per switch, freed with the old graph.
 *
 * @module
 */

import type { PostAddons, PostNode } from "../three_types_post.ts";

/** The SMAA stage's output and the nodes the pipeline disposes with it. */
export interface SmaaStage {
  readonly color: PostNode;
  readonly disposables: readonly { dispose(): void }[];
}

/**
 * Builds the SMAA stage on a texture node of the sRGB-encoded colour. The caller converts the
 * colour to a texture itself and disposes that render-to-texture node with the pipeline; the SMAA
 * node (its three render targets and lookup textures) is returned for disposal too.
 */
export function buildSmaaStage(
  addons: Pick<PostAddons, "smaa">,
  encodedTexture: PostNode,
): SmaaStage {
  const node = addons.smaa(encodedTexture);
  return { color: node, disposables: [node] };
}
