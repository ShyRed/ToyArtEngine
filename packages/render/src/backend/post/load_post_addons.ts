/**
 * Loads the three.js addon effect nodes of the post graph (GTAO, bloom, Gaussian blur, FXAA) with
 * dynamic imports, next to `load_backend.ts`, so the static import graph of `@toyart/render` (and
 * `@toyart/engine`) stays three-free (invariant 8). Called once when a browser Game starts.
 *
 * @module
 */

import type { PostAddons } from "../three_types_post.ts";

/** Internal: the addon factories `ao`, `bloom`, `gaussianBlur` and `fxaa`. */
export async function loadPostAddons(): Promise<PostAddons> {
  const [gtao, bloom, blur, fxaa] = await Promise.all([
    import("three/addons/tsl/display/GTAONode.js"),
    import("three/addons/tsl/display/BloomNode.js"),
    import("three/addons/tsl/display/GaussianBlurNode.js"),
    import("three/addons/tsl/display/FXAANode.js"),
  ]);
  return {
    ao: (gtao as { ao: PostAddons["ao"] }).ao,
    bloom: (bloom as { bloom: PostAddons["bloom"] }).bloom,
    gaussianBlur: (blur as { gaussianBlur: PostAddons["gaussianBlur"] }).gaussianBlur,
    fxaa: (fxaa as { fxaa: PostAddons["fxaa"] }).fxaa,
  };
}
