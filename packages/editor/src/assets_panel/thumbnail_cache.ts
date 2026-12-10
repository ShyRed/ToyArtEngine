/**
 * The asset browser's thumbnail cache (EDT-31, M22 §10): a session map of loads, and behind it the
 * Host's persistent `thumbnailCache` (the engine backs it with the Generation Cache, kind
 * `thumbnail`). A thumbnail is looked up by `<content hash or recipe@version:seed>:<version>`; one
 * rendered once is read back from the persistent cache after a reload instead of rendering again.
 *
 * @module
 */

import type { AssetManifestView } from "@toyart/assets";
import type { GeneratorRegistry, RecipeLibrary } from "@toyart/procgen";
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

/** What an Asset's picture depends on besides its own content (see {@link assetThumbnailKey}). */
export interface ThumbnailDependencies {
  /**
   * Content hashes of the Assets the picture draws: a Prefab's meshes, textures and nested
   * Prefabs, transitively. Re-importing one changes them but not the Prefab's own hash.
   */
  readonly hashes?: readonly string[];
  /** `<generator>@<version>` a Recipe Asset draws with (a Generator Version bump redraws it). */
  readonly generator?: string | null;
}

/**
 * The cache key of an Asset's thumbnail: `<hash>[+<digest of dependency hashes>][+<generator>]
 * :<THUMBNAIL_VERSION>`, so a re-imported dependency or a new Generator Version renders again
 * instead of reusing the old picture from the persistent cache.
 */
export function assetThumbnailKey(
  item: Pick<AssetListItem, "hash">,
  dependencies: ThumbnailDependencies = {},
): string {
  const hashes = [...(dependencies.hashes ?? [])].sort();
  const parts = [
    item.hash,
    ...(hashes.length === 0 ? [] : [hashDigest(hashes.join(","))]),
    ...(dependencies.generator ? [dependencies.generator] : []),
  ];
  return `${parts.join("+")}:${THUMBNAIL_VERSION}`;
}

/**
 * What the thumbnail of `item` depends on: for a Prefab the hashes of its transitive manifest
 * dependencies, for a Recipe Asset its Generator (`recipeGenerator`, null when unknown).
 */
export function thumbnailDependencies(
  item: Pick<AssetListItem, "id" | "type">,
  manifest: Pick<AssetManifestView, "dependencies" | "entry">,
  recipeGenerator: (assetId: string) => string | null = () => null,
): ThumbnailDependencies {
  if (item.type === "recipe") return { generator: recipeGenerator(item.id) };
  if (item.type !== "prefab") return {};
  const ids = manifest.dependencies(item.id, { transitive: true });
  return { hashes: ids.map((id) => manifest.entry(id)?.hash ?? id) };
}

/** `<generator>@<version>` of Recipe `name` (its pinned version, else the registered one). */
export function recipeGeneratorTag(
  library: Pick<RecipeLibrary, "get">,
  generators: Pick<GeneratorRegistry, "get">,
  name: string,
): string | null {
  try {
    const recipe = library.get(name);
    if (recipe.generator === null) return null;
    const version = recipe.generatorVersion ?? generators.get(recipe.generator).version;
    return `${recipe.generator}@${version}`;
  } catch {
    return null; // an unknown Recipe or Generator: the tile shows its glyph anyway
  }
}

/** A short stable digest of `text` (two FNV-1a 32-bit hashes, 16 hex digits). */
function hashDigest(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ code, 0x01000193) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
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
