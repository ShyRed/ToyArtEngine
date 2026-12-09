/**
 * Static Batch planning (M11 contract §11.5, PERF-06), three-free: a mesh drawn exactly once by
 * its owner is not instanced; it joins the Static Batch of the Chunk its instance stands in. Each
 * owner hands its single items over with world matrices; the plan files them by Chunk Key, marks
 * the Chunk dirty and reports it as due {@link REGENERATE_DEBOUNCE_MS} after its last change, or
 * at the latest {@link REGENERATE_MAX_WAIT_MS} after its first unbuilt change (so changes that keep
 * coming never starve a Chunk), when render submits one `{ kind: "merge" }` job for the Chunk (one
 * merged part per Material Family, so one draw per (Chunk, family)). Since M21 (PERF-03) a dirty
 * Chunk is also due at once when generation has settled (no job in flight, nothing left to apply):
 * no further change is coming to wait for, as at the end of a Level load.
 *
 * Render must not import `@toyart/world`, so the Chunk Key is computed here with the same 64 m
 * square cells (`CHUNK_SIZE_M` of world) as `"<x>,<z>"`.
 *
 * @module
 */

import type { EntityId } from "@toyart/core";

/** Debounce of regeneration and Static Batch rebuilds, ms (TUNED, §11.1, §11.5). */
export const REGENERATE_DEBOUNCE_MS = 100;
/** Longest a dirty Chunk waits for its rebuild while changes keep coming, ms (TUNED, §11.5). */
export const REGENERATE_MAX_WAIT_MS = 500;
/** Chunk edge length, meters (world's `CHUNK_SIZE_M`). */
export const STATIC_CHUNK_SIZE_M = 64;

/**
 * One single-instance mesh of an owner, relative to the corner of its Chunk: far from the World
 * origin a float32 World Position keeps only centimetres (6.25 cm at 1,000 km), so merged vertices
 * stay small and the Chunk's draw is placed at corner − origin, computed in float64.
 */
export interface StaticItem<M> {
  readonly mesh: M;
  /** The Chunk Key ({@link staticChunkKey}) of the item's World translation. */
  readonly chunk: string;
  /** Column-major matrix (16 floats) from mesh space to the Chunk's corner space. */
  readonly matrix: Float32Array;
}

/** The Chunk Key `"<x>,<z>"` of a world position. */
export function staticChunkKey(x: number, z: number): string {
  const cx = Math.floor(x / STATIC_CHUNK_SIZE_M) + 0;
  const cz = Math.floor(z / STATIC_CHUNK_SIZE_M) + 0;
  return `${cx},${cz}`;
}

/** The World corner (minimum x and z, m) of the Chunk `"<x>,<z>"`, written into `out`. */
export function staticChunkCorner(chunk: string, out: { x: number; z: number }): void {
  const comma = chunk.indexOf(",");
  out.x = Number(chunk.slice(0, comma)) * STATIC_CHUNK_SIZE_M;
  out.z = Number(chunk.slice(comma + 1)) * STATIC_CHUNK_SIZE_M;
}

/**
 * The item of `mesh` placed by a float64 World matrix: its Chunk from the World translation, its
 * matrix relative to that Chunk's corner (subtracted in float64, then rounded to float32).
 */
export function staticItemOf<M>(mesh: M, world: Readonly<Float64Array>): StaticItem<M> {
  const chunk = staticChunkKey(world[12], world[14]);
  const corner = { x: 0, z: 0 };
  staticChunkCorner(chunk, corner);
  const matrix = Float32Array.from(world);
  matrix[12] = world[12] - corner.x;
  matrix[14] = world[14] - corner.z;
  return { mesh, chunk, matrix };
}

interface ChunkState<M> {
  readonly key: string;
  readonly items: Map<EntityId, StaticItem<M>[]>;
  /** Time of the last change; -1 when clean. */
  dirtySince: number;
  /** Time of the first change since the Chunk was last taken; -1 when clean. */
  firstDirty: number;
}

/** The owners' single items by Chunk, with rebuild debouncing (see the module doc). */
export class StaticBatchPlan<M> {
  readonly #chunks = new Map<string, ChunkState<M>>();
  /** The values of `#chunks`, walked every Frame. */
  readonly #chunkList: ChunkState<M>[] = [];
  /** Chunks each owner has items in. */
  readonly #owners = new Map<EntityId, Set<string>>();
  readonly #debounceMs: number;
  readonly #maxWaitMs: number;
  readonly #due: string[] = [];

  constructor(debounceMs = REGENERATE_DEBOUNCE_MS, maxWaitMs = REGENERATE_MAX_WAIT_MS) {
    this.#debounceMs = debounceMs;
    this.#maxWaitMs = maxWaitMs;
  }

  /**
   * Replaces every single item of an owner (empty: removes them); marks touched Chunks dirty.
   * Returns the touched Chunks (the owner's old and new ones).
   */
  setOwnerItems(owner: EntityId, items: readonly StaticItem<M>[], now: number): Set<string> {
    const touched = this.removeOwner(owner, now);
    if (items.length === 0) return touched;
    const chunks = new Set<string>();
    for (const item of items) {
      const key = item.chunk;
      let chunk = this.#chunks.get(key);
      if (chunk === undefined) {
        chunk = { key, items: new Map(), dirtySince: -1, firstDirty: -1 };
        this.#chunks.set(key, chunk);
        this.#chunkList.push(chunk);
      }
      let list = chunk.items.get(owner);
      if (list === undefined) {
        list = [];
        chunk.items.set(owner, list);
      }
      list.push(item);
      markDirty(chunk, now);
      chunks.add(key);
      touched.add(key);
    }
    this.#owners.set(owner, chunks);
    return touched;
  }

  /** Removes an owner's items; their Chunks become dirty. Returns those Chunks. */
  removeOwner(owner: EntityId, now: number): Set<string> {
    const chunks = this.#owners.get(owner);
    if (chunks === undefined) return new Set();
    this.#owners.delete(owner);
    for (const key of chunks) {
      const chunk = this.#chunks.get(key);
      if (chunk === undefined) continue;
      chunk.items.delete(owner);
      markDirty(chunk, now);
    }
    return new Set(chunks);
  }

  /** True when the owner has items. */
  hasOwner(owner: EntityId): boolean {
    return this.#owners.has(owner);
  }

  /**
   * Dirty Chunks whose debounce has passed, or whose first unbuilt change is older than the max
   * wait, or every dirty Chunk when `generationSettled` (no generation job in flight and no result
   * left to apply); each is marked clean as it is returned. The returned array is reused by the
   * next call (no allocation per Frame).
   */
  takeDue(now: number, generationSettled = false): readonly string[] {
    const due = this.#due;
    due.length = 0;
    const chunks = this.#chunkList;
    for (let index = chunks.length - 1; index >= 0; index--) {
      const chunk = chunks[index];
      if (chunk.dirtySince < 0) continue;
      const settled = now - chunk.dirtySince >= this.#debounceMs;
      const starved = now - chunk.firstDirty >= this.#maxWaitMs;
      if (!settled && !starved && !generationSettled) continue;
      chunk.dirtySince = -1;
      chunk.firstDirty = -1;
      due.push(chunk.key);
      if (chunk.items.size === 0) {
        this.#chunks.delete(chunk.key);
        chunks[index] = chunks[chunks.length - 1];
        chunks.pop();
      }
    }
    return due;
  }

  /** Every item of a Chunk, owners in EntityId order. */
  itemsOf(chunk: string): StaticItem<M>[] {
    const state = this.#chunks.get(chunk);
    if (state === undefined) return [];
    // By owner, not by arrival: the same Chunk merges to the same job on every load, so its result
    // is found in the Generation Cache (M21 §11.3).
    const owners = [...state.items.keys()].sort((a, b) => a - b);
    const items: StaticItem<M>[] = [];
    for (const owner of owners) items.push(...state.items.get(owner)!);
    return items;
  }

  /** The Chunks an owner has items in (tests, debugging). */
  chunksOf(owner: EntityId): ReadonlySet<string> {
    return this.#owners.get(owner) ?? new Set();
  }

  /** True while any Chunk waits for its rebuild. */
  get dirty(): boolean {
    const chunks = this.#chunkList;
    for (let index = 0; index < chunks.length; index++) {
      if (chunks[index].dirtySince >= 0) return true;
    }
    return false;
  }
}

function markDirty(chunk: ChunkState<unknown>, now: number): void {
  if (chunk.firstDirty < 0) chunk.firstDirty = now;
  chunk.dirtySince = now;
}
