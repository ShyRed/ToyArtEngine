/**
 * Post stage 7 as SMAA (M21 contract §7, REN-35, ADR 0129): where the scene pass cannot
 * multisample above `low` (medium on WebGL2), after the sRGB encode and before the grade, like
 * FXAA. Absent from `low` graphs.
 *
 * - Implementation note (Seed): until stream I builds the `SMAANode` stage, SMAA renders through
 *   the FXAA addon, so the graph's place, input and disposal are already the final ones.
 *
 * @module
 */

import type { PostAddons, PostNode } from "../three_types_post.ts";
import { buildFxaaStage } from "./fxaa_stage.ts";

/**
 * Builds the SMAA stage on a texture node of the sRGB-encoded colour. The caller converts the
 * colour to a texture itself and disposes that render-to-texture node with the pipeline.
 */
export function buildSmaaStage(
  addons: Pick<PostAddons, "fxaa">,
  encodedTexture: PostNode,
): PostNode {
  return buildFxaaStage(addons, encodedTexture);
}
