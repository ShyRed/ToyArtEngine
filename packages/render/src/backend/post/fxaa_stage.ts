/**
 * Post stage 7, FXAA (M03 contract §8.1): on `low`, and on `medium` with WebGL2 (where MSAA is not
 * used). FXAA needs sRGB-encoded (perceptual) input, so it runs after the encode and before the
 * grade (principles.md §8 order). Absent from the graph otherwise.
 *
 * @module
 */

import type { PostAddons, PostNode } from "../three_types_post.ts";

/**
 * Builds stage 7 on a texture node of the sRGB-encoded color. The caller converts the color to a
 * texture itself (and disposes that render-to-texture node with the pipeline): handed a texture,
 * three's `fxaa()` does not create a render target of its own.
 */
export function buildFxaaStage(
  addons: Pick<PostAddons, "fxaa">,
  encodedTexture: PostNode,
): PostNode {
  return addons.fxaa(encodedTexture);
}
