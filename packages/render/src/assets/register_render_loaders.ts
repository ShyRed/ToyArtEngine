/**
 * Render's Asset loaders (AST-03, AST-04, M04 §12.2): engine wiring calls
 * {@link registerRenderAssetLoaders} after renderer init, so the registry loads `mesh` and
 * `texture` Assets through lazily imported three.js addons. Registering imports nothing: the
 * loaders' own code (`backend/assets/render_loaders.ts`, M22 §2.3) loads through `import()` with
 * the first mesh or texture load, and the addons on the first acquire that needs them
 * (`load_gltf_addons.ts`).
 *
 * @module
 */

import type { AssetLoader, AssetRegistry, AssetType } from "@toyart/assets";
import type { GltfAddons } from "../backend/assets/load_gltf_addons.ts";
import type {
  RenderAssetContext,
  RenderAssetContextSource,
} from "../backend/assets/mesh_loader.ts";
import type { RenderLoaders } from "../backend/assets/render_loaders.ts";
import type { ImageDecoder } from "../backend/assets/texture_loader.ts";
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
  addons?: GltfAddons,
  decode?: ImageDecoder,
): void {
  let loaders: Promise<RenderLoaders> | null = null;
  const load = (): Promise<RenderLoaders> => {
    loaders ??= import("../backend/assets/render_loaders.ts")
      .then((module) => module.createRenderLoaders(context, addons, decode))
      .catch((error) => {
        loaders = null; // the next load tries again
        throw error;
      });
    return loaders;
  };
  assets.registerLoader(lazyLoader("mesh", () => load().then((both) => both.mesh)));
  assets.registerLoader(lazyLoader("texture", () => load().then((both) => both.texture)));
}

/** A loader of `type` whose code loads with its first `load`. */
function lazyLoader<T>(type: AssetType, real: () => Promise<AssetLoader<T>>): AssetLoader<T> {
  let loaded: AssetLoader<T> | null = null;
  return {
    type,
    async load(entry, bytes, ctx) {
      loaded ??= await real();
      return await loaded.load(entry, bytes, ctx);
    },
    dispose(value) {
      // A value exists only after a load, so the real loader is there.
      loaded?.dispose(value);
    },
  };
}

/** The running backend behind a browser render Plugin's Renderer (null before start, headless). */
function backendOf(renderer: Renderer): RenderBackend | null {
  return (renderer as { readonly backendInstance?: RenderBackend | null }).backendInstance ?? null;
}

export type { RenderAssetContext };
