/**
 * Render's Asset loaders (AST-03, AST-04, M04 §12.2): engine wiring calls
 * {@link registerRenderAssetLoaders} after renderer init, so the registry loads `mesh` and
 * `texture` Assets through lazily imported three.js addons. Registering imports nothing: the
 * addons load on the first acquire of a mesh or texture (`load_gltf_addons.ts`).
 *
 * @module
 */

import type { AssetRegistry } from "@toyart/assets";
import { GltfAddons } from "../backend/assets/load_gltf_addons.ts";
import {
  createMeshLoader,
  type RenderAssetContext,
  type RenderAssetContextSource,
} from "../backend/assets/mesh_loader.ts";
import { createTextureLoader, type ImageDecoder } from "../backend/assets/texture_loader.ts";
import type { RenderBackend } from "../backend/render_backend.ts";
import type { Renderer } from "../renderer.ts";

/** Called by engine wiring after renderer init: registers the "mesh" and "texture" loaders on the registry. */
export function registerRenderAssetLoaders(assets: AssetRegistry, renderer: Renderer): void {
  registerRenderLoadersWith(assets, () => backendOf(renderer)?.assetContext() ?? null);
}

/**
 * Internal (tests): registers both loaders reading the backend through `context`, with these
 * addons (default: three's, imported on first use) and image decoder.
 */
export function registerRenderLoadersWith(
  assets: AssetRegistry,
  context: RenderAssetContextSource,
  addons: GltfAddons = new GltfAddons(),
  decode?: ImageDecoder,
): void {
  assets.registerLoader(createMeshLoader(context, addons));
  assets.registerLoader(createTextureLoader(context, addons, decode));
}

/** The running backend behind a browser render Plugin's Renderer (null before start, headless). */
function backendOf(renderer: Renderer): RenderBackend | null {
  return (renderer as { readonly backendInstance?: RenderBackend | null }).backendInstance ?? null;
}

export type { RenderAssetContext };
