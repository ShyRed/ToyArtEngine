/**
 * The Generation Cache the backend's generated content shares (M21 contract §11.3): Texture
 * Bakes (`bake`) and Impostor atlases (`impostor`) read and write one cache per page, so its
 * least-recently-used accounting sees both. `?nocache=1` gives the no-op cache (tests, cold
 * measurements).
 *
 * @module
 */

import {
  createNoopGenerationCache,
  type GenerationCache,
  openGenerationCache,
} from "@toyart/procgen";

let shared: Promise<GenerationCache> | null = null;

/** The page's Generation Cache (opened once), or a no-op one under `?nocache=1`. */
export function backendGenerationCache(): Promise<GenerationCache> {
  if (shared !== null) return shared;
  const search = (globalThis as { location?: { search?: string } }).location?.search ?? "";
  shared = new URLSearchParams(search).get("nocache") === "1"
    ? Promise.resolve(createNoopGenerationCache())
    : openGenerationCache();
  return shared;
}
