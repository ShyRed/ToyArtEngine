/**
 * The asset browser's thumbnail cache (EDT-31, M22 §10): a session map of loads, and behind it the
 * Host's persistent `thumbnailCache` (the engine backs it with the Generation Cache, kind
 * `thumbnail`). A thumbnail is looked up by `<content hash or recipe@version:seed>:<version>`; one
 * rendered once is read back from the persistent cache after a reload instead of rendering again.
 *
 * @module
 */

import type { EditorThumbnailCache } from "../host.ts";
import type { ContentThumbnailTarget } from "../save/seams.ts";
import type { AssetListItem } from "./asset_list.ts";

/** TUNED (M22 §10): bump when thumbnails look different, so cached pictures are not reused. */
export const THUMBNAIL_VERSION = 1;

/** The renderer seam a loader uses (`renderer.thumbnail`, a data URL). */
export interface ThumbnailRendererLike {
  thumbnail?(target: ContentThumbnailTarget, size?: number): Promise<string>;
}

/** Converts between the renderer's URL and the cache's PNG blob. */
export interface ThumbnailCodec {
  toBlob(url: string): Promise<Blob>;
  toUrl(png: Blob): string;
}

/** The browser codec: data URLs to blobs through `fetch`, blobs to object URLs. */
export const BROWSER_THUMBNAIL_CODEC: ThumbnailCodec = {
  toBlob: async (url) => await (await fetch(url)).blob(),
  toUrl: (png) => URL.createObjectURL(png),
};

/** The cache key of an Asset's thumbnail. */
export function assetThumbnailKey(item: Pick<AssetListItem, "hash">): string {
  return `${item.hash}:${THUMBNAIL_VERSION}`;
}

/** The cache key of a Recipe thumbnail at a seed (shipped Recipes have no content hash). */
export function recipeThumbnailKey(recipe: string, version: number, seed: number): string {
  return `${recipe}@${version}:${seed}:${THUMBNAIL_VERSION}`;
}

/**
 * What the asset browser renders for an Asset, or null when it shows a glyph or image. A Recipe
 * Asset draws its Recipe (named by `recipeName`, which is null for an unknown Recipe) at seed 0.
 */
export function thumbnailTarget(
  item: Pick<AssetListItem, "id" | "type">,
  recipeName: (assetId: string) => string | null = (assetId) => assetId,
): ContentThumbnailTarget | null {
  switch (item.type) {
    case "mesh":
      return { mesh: item.id };
    case "prefab":
      return { prefab: item.id };
    case "recipe": {
      const recipe = recipeName(item.id);
      return recipe === null ? null : { recipe, seed: 0 };
    }
    default:
      return null;
  }
}

/** Loads thumbnails: session map, then the persistent cache, then the renderer. */
export interface ThumbnailLoader {
  /** The thumbnail URL for `target` under `key`; rejects when the renderer cannot draw it. */
  load(target: ContentThumbnailTarget, key: string): Promise<string>;
}

/** Options of {@link createThumbnailLoader}. */
export interface ThumbnailLoaderOptions {
  readonly renderer: ThumbnailRendererLike;
  /** The Host's persistent cache; without it thumbnails live for the session only. */
  readonly cache?: EditorThumbnailCache;
  readonly codec?: ThumbnailCodec;
}

/** A loader with its own session map. */
export function createThumbnailLoader(options: ThumbnailLoaderOptions): ThumbnailLoader {
  const { renderer, cache } = options;
  const codec = options.codec ?? BROWSER_THUMBNAIL_CODEC;
  const session = new Map<string, Promise<string>>();
  const fromCacheOrRender = async (target: ContentThumbnailTarget, key: string) => {
    const stored = await cache?.get(key).catch(() => undefined);
    if (stored !== undefined) return codec.toUrl(stored);
    if (renderer.thumbnail === undefined) throw new Error("The renderer draws no thumbnails.");
    const url = await renderer.thumbnail(target);
    if (cache !== undefined) {
      // A failed write only costs a render after the next reload.
      void codec.toBlob(url).then((png) => cache.put(key, png)).catch(() => {});
    }
    return url;
  };
  return {
    load(target, key) {
      let loading = session.get(key);
      if (loading === undefined) {
        loading = fromCacheOrRender(target, key);
        session.set(key, loading);
        loading.catch(() => session.delete(key));
      }
      return loading;
    },
  };
}

const loaders = new WeakMap<object, ThumbnailLoader>();

/** The session's loader for a renderer (one per renderer, so the session map survives remounts). */
export function thumbnailLoaderFor(
  renderer: ThumbnailRendererLike,
  cache: EditorThumbnailCache | undefined,
): ThumbnailLoader {
  let loader = loaders.get(renderer);
  if (loader === undefined) {
    loader = createThumbnailLoader({ renderer, cache });
    loaders.set(renderer, loader);
  }
  return loader;
}
