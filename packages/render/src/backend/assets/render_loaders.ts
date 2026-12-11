/**
 * The `mesh` and `texture` Asset loaders themselves (M04 §12.2), loaded through `import()` by
 * `register_render_loaders.ts` with the first mesh or texture load (M22 §2.3): the glTF steps,
 * the texture decoding and their helpers stay out of a Game's eager chunks.
 *
 * Internal module.
 *
 * @module
 */

import type { AssetLoader } from "@toyart/assets";
import type { Texture } from "../three_types.ts";
import { GltfAddons } from "./load_gltf_addons.ts";
import { createMeshLoader, type RenderAssetContextSource } from "./mesh_loader.ts";
import type { LoadedModelAsset } from "./model_asset.ts";
import { createTextureLoader, type ImageDecoder } from "./texture_loader.ts";

/** Both render loaders of one registry. */
export interface RenderLoaders {
  readonly mesh: AssetLoader<LoadedModelAsset>;
  readonly texture: AssetLoader<Texture>;
}

/** Creates both loaders reading the backend through `context` (default addons: three's). */
export function createRenderLoaders(
  context: RenderAssetContextSource,
  addons: GltfAddons = new GltfAddons(),
  decode?: ImageDecoder,
): RenderLoaders {
  return {
    mesh: createMeshLoader(context, addons),
    texture: createTextureLoader(context, addons, decode),
  };
}
