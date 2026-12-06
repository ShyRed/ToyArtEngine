/**
 * The kit's `navMap` Resource (M16 contract §10.3): a Nav Map (`@toyart/world`) filled from the
 * Walkable Data of `game.critical`. A Chunk whose Critical Data has a walkable output is added under
 * its Chunk Key string ("x,z") and removed when its data goes away (eviction, Level change). Games
 * may `add` their own grids under other keys (hand-authored Levels); the feed never touches them.
 *
 * @module
 */

import type { CriticalChunk, World } from "@toyart/core";
import {
  chunkKeyToString,
  createNavMap,
  type NavMap,
  walkableGridFromCritical,
} from "@toyart/world";
import type { GameBase } from "../../game.ts";
import { walkableOutputOf } from "./walkable_output.ts";

declare module "@toyart/core" {
  interface ResourceTypes {
    /** M16 §10.3: the walkable grids NPC pathfinding searches. */
    navMap: NavMap;
  }
}

/** What the feed remembers between runs (per World). */
export interface NavFeedState {
  /** Chunk Key string → the Critical Data the grid was built from (the feed's own keys only). */
  readonly fed: Map<string, CriticalChunk>;
  lastRevision: number;
  lastCurrent: CriticalChunk | undefined;
}

/** A fresh feed state. */
export function createNavFeedState(): NavFeedState {
  return { fed: new Map(), lastRevision: -1, lastCurrent: undefined };
}

/**
 * Makes `map` hold exactly one grid per walkable Chunk of `chunks` among the keys the feed owns:
 * adds new and changed Chunks (a new Critical Data object), removes the ones that are gone. Returns
 * true when the map changed.
 */
export function syncNavMap(
  map: NavMap,
  state: NavFeedState,
  chunks: Iterable<CriticalChunk>,
): boolean {
  const seen = new Set<string>();
  let changed = false;
  for (const chunk of chunks) {
    const walkable = walkableOutputOf(chunk);
    if (walkable === undefined) continue;
    const key = chunkKeyToString(chunk.chunk);
    if (seen.has(key)) continue;
    seen.add(key);
    if (state.fed.get(key) === chunk) continue;
    map.add(key, walkableGridFromCritical(walkable, chunk.chunk));
    state.fed.set(key, chunk);
    changed = true;
  }
  for (const key of [...state.fed.keys()]) {
    if (seen.has(key)) continue;
    map.remove(key);
    state.fed.delete(key);
    changed = true;
  }
  return changed;
}

/** The Critical Data a Game holds now: the Level's Chunk and every Open World Chunk with data. */
export function criticalChunksOf(world: World, game: GameBase): CriticalChunk[] {
  const chunks: CriticalChunk[] = [];
  const current = game.critical.current();
  if (current !== undefined) chunks.push(current);
  if (game.openWorld.active) {
    const store = world.resource("criticalData");
    for (const info of game.openWorld.chunks()) {
      const data = store.get(info.key);
      if (data !== undefined) chunks.push(data);
    }
  }
  return chunks;
}

/**
 * One feed step: re-reads the Game's Critical Data when the store's revision or the Level's Chunk
 * changed since the last step (cheap otherwise: no allocation).
 */
export function feedNavMap(world: World, game: GameBase, state: NavFeedState): void {
  const revision = world.resource("criticalData").revision;
  const current = game.critical.current();
  if (revision === state.lastRevision && current === state.lastCurrent) return;
  state.lastRevision = revision;
  state.lastCurrent = current;
  syncNavMap(world.resource("navMap"), state, criticalChunksOf(world, game));
}

/** A new, empty Nav Map for the Resource. */
export function createNavMapValue(): NavMap {
  return createNavMap();
}
