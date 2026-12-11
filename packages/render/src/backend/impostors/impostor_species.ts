/**
 * One Impostor species' atlas and its life cycle (REN-39; M21 contract §11.3, §13): the atlas is
 * either a render target the baker drew into, or a `DataTexture` uploaded from a Generation Cache
 * entry (`impostor_cache.ts`). Both are sampled alike by the card material.
 *
 * A species waits for a bake (`baked` false), asks the cache once per look (`lookup`), and bakes
 * on the GPU only after a miss. Since M23 (§9.3) a GPU bake draws into an atlas of its own over
 * several Frames and is adopted when complete ({@link adoptBakedAtlas}), so a re-bake keeps the old
 * atlas until then; during the Level warm-up's hidden Frames a species without an atlas borrows a
 * blank one (`warmUpAtlas`), so the card pipeline compiles before play (§8.2). `generation` grows with every invalidation (a Quality switch with
 * a new view size, a key light that turned), so a cache answer for an older look is dropped.
 *
 * @module
 */

import type { Any } from "../grass/grass_material.ts";
import { atlasBytes } from "./impostor_atlas.ts";
import { createAtlasDataTexture, type ImpostorCacheEntry } from "./impostor_cache.ts";

/** Where a species' next bake stands with the Generation Cache. */
export type SpeciesLookup = "none" | "pending" | "missed";

/** A baked (or waiting) species. */
export interface Species {
  readonly key: string;
  /** The render target of GPU bakes (kept while it is the current atlas). */
  target: Any | null;
  /** The cached atlas texture (when the current atlas came from the cache). */
  uploaded: Any | null;
  /**
   * A blank atlas lent during the Level warm-up's hidden Frames to a species without an atlas yet
   * (shared by the renderer, never disposed here), so its cards draw and compile; else null.
   */
  warmUpAtlas: Any | null;
  viewSize: number;
  /** Card centre relative to the owner's position at bake time. */
  offset: { x: number; y: number; z: number };
  radius: number;
  baked: boolean;
  lookup: SpeciesLookup;
  generation: number;
}

/** A species that has not been baked yet. */
export function newSpecies(key: string): Species {
  return {
    key,
    target: null,
    uploaded: null,
    warmUpAtlas: null,
    viewSize: 0,
    offset: { x: 0, y: 0, z: 0 },
    radius: 0,
    baked: false,
    lookup: "none",
    generation: 0,
  };
}

/** Marks a species for a new bake (from the cache first). */
export function invalidateSpecies(species: Species): void {
  species.baked = false;
  species.lookup = "none";
  species.generation++;
}

/** The species' current atlas texture (or the warm-up's blank one), or null before its first bake. */
export function speciesAtlasTexture(species: Species): Any | null {
  return species.uploaded ?? species.target?.texture ?? species.warmUpAtlas;
}

/** GPU bytes of the species' current atlas. */
export function speciesAtlasBytes(species: Species): number {
  return species.target !== null || species.uploaded !== null ? atlasBytes(species.viewSize) : 0;
}

/**
 * Makes a finished GPU bake's render target the species' atlas (the previous atlas, cached or
 * baked, is freed) with the bake's card offset and radius.
 */
export function adoptBakedAtlas(
  species: Species,
  target: Any,
  viewSize: number,
  offset: { readonly x: number; readonly y: number; readonly z: number },
  radius: number,
): void {
  species.uploaded?.dispose();
  species.uploaded = null;
  if (species.target !== target) species.target?.dispose();
  species.target = target;
  species.viewSize = viewSize;
  species.offset = { x: offset.x, y: offset.y, z: offset.z };
  species.radius = radius;
  species.baked = true;
  species.lookup = "none";
}

/** Makes a cached entry the species' atlas (the render target, if any, is freed). */
export function applyCachedAtlas(three: Any, species: Species, entry: ImpostorCacheEntry): void {
  species.target?.dispose();
  species.target = null;
  species.uploaded?.dispose();
  species.uploaded = createAtlasDataTexture(three, entry.pixels, entry.viewSize);
  species.viewSize = entry.viewSize;
  species.offset = { x: entry.offset.x, y: entry.offset.y, z: entry.offset.z };
  species.radius = entry.radius;
  species.baked = true;
  species.lookup = "none";
}

/** Frees the species' atlas. */
export function disposeSpecies(species: Species): void {
  species.target?.dispose();
  species.uploaded?.dispose();
  species.target = null;
  species.uploaded = null;
}
