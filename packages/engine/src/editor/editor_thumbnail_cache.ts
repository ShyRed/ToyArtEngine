/**
 * `EditorHost.thumbnailCache` (M22 §10): the editor's asset grid keeps rendered thumbnails across
 * reloads in the Generation Cache (IndexedDB `toyart-generation`, namespace `thumbnail`). The
 * editor builds the key (`<asset content hash or recipe@version:seed>:<THUMBNAIL_VERSION>`); the
 * cache adds the engine's major.minor and hashes it. The Game session's cache is used, so
 * `game.generation.cache = false` and `?nocache=1` bypass thumbnails too.
 *
 * Internal module.
 *
 * @module
 */

import type { GenerationCache } from "@toyart/procgen";

/** The engine twin of the editor's `EditorHost.thumbnailCache` (M22 §10). */
export interface EngineThumbnailCache {
  /** The stored PNG of `key`, or undefined. */
  get(key: string): Promise<Blob | undefined>;
  /** Stores `png` under `key`. */
  put(key: string, png: Blob): Promise<void>;
}

/** The Generation Cache namespace of editor thumbnails. */
export const THUMBNAIL_CACHE_NAMESPACE = "thumbnail";

/** Thumbnails over `cache` (called per use, so the session cache opens lazily). */
export function createEditorThumbnailCache(
  cache: () => Pick<GenerationCache, "get" | "put">,
): EngineThumbnailCache {
  return {
    async get(key) {
      const bytes = await cache().get(THUMBNAIL_CACHE_NAMESPACE, key);
      return bytes === null ? undefined : new Blob([new Uint8Array(bytes)], { type: "image/png" });
    },
    async put(key, png) {
      await cache().put(THUMBNAIL_CACHE_NAMESPACE, key, new Uint8Array(await png.arrayBuffer()));
    },
  };
}
