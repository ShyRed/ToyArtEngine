/**
 * Static Batch planning (M11 contract §11.5, PERF-06), three-free: a mesh drawn exactly once by
 * its owner is not instanced; it joins the Static Batch of the Chunk its instance stands in. Each
 * owner hands its single items over with world matrices; the plan files them by Chunk Key, marks
 * the Chunk dirty and reports it as due {@link REGENERATE_DEBOUNCE_MS} after its last change, when
 * render submits one `{ kind: "merge" }` job for the Chunk (one merged part per Material Family,
 * so one draw per (Chunk, family)).
 *
 * Render must not import `@toyart/world`, so the Chunk Key is computed here with the same 64 m
 * square cells (`CHUNK_SIZE_M` of world) as `"<x>,<z>"`.
 *
 * @module
 */

import type { EntityId } from "@toyart/core";

/** Debounce of regeneration and Static Batch rebuilds, ms (TUNED, §11.1, §11.5). */
export const REGENERATE_DEBOUNCE_MS = 100;
/** Chunk edge length, meters (world's `CHUNK_SIZE_M`). */
export const STATIC_CHUNK_SIZE_M = 64;

/** One single-instance mesh of an owner, in world space. */
export interface StaticItem<M> {
  readonly mesh: M;
  /** Column-major world matrix (16 floats). */
  readonly matrix: Float32Array;
}

/** The Chunk Key `"<x>,<z>"` of a world position. */
export function staticChunkKey(x: number, z: number): string {
  const cx = Math.floor(x / STATIC_CHUNK_SIZE_M) + 0;
  const cz = Math.floor(z / STATIC_CHUNK_SIZE_M) + 0;
  return `${cx},${cz}`;
}

interface ChunkState<M> {
  readonly items: Map<EntityId, StaticItem<M>[]>;
  /** Time of the last change; -1 when clean. */
  dirtySince: number;
}

/** The owners' single items by Chunk, with rebuild debouncing (see the module doc). */
export class StaticBatchPlan<M> {
  readonly #chunks = new Map<string, ChunkState<M>>();
  /** Chunks each owner has items in. */
  readonly #owners = new Map<EntityId, Set<string>>();
  readonly #debounceMs: number;

  constructor(debounceMs = REGENERATE_DEBOUNCE_MS) {
    this.#debounceMs = debounceMs;
  }

  /** Replaces every single item of an owner (empty: removes them); marks touched Chunks dirty. */
  setOwnerItems(owner: EntityId, items: readonly StaticItem<M>[], now: number): void {
    this.removeOwner(owner, now);
    if (items.length === 0) return;
    const chunks = new Set<string>();
    for (const item of items) {
      const key = staticChunkKey(item.matrix[12], item.matrix[14]);
      let chunk = this.#chunks.get(key);
      if (chunk === undefined) {
        chunk = { items: new Map(), dirtySince: now };
        this.#chunks.set(key, chunk);
      }
      let list = chunk.items.get(owner);
      if (list === undefined) {
        list = [];
        chunk.items.set(owner, list);
      }
      list.push(item);
      chunk.dirtySince = now;
      chunks.add(key);
    }
    this.#owners.set(owner, chunks);
  }

  /** Removes an owner's items; their Chunks become dirty. */
  removeOwner(owner: EntityId, now: number): void {
    const chunks = this.#owners.get(owner);
    if (chunks === undefined) return;
    this.#owners.delete(owner);
    for (const key of chunks) {
      const chunk = this.#chunks.get(key);
      if (chunk === undefined) continue;
      chunk.items.delete(owner);
      chunk.dirtySince = now;
    }
  }

  /** True when the owner has items. */
  hasOwner(owner: EntityId): boolean {
    return this.#owners.has(owner);
  }

  /** Dirty Chunks whose debounce has passed; each is marked clean as it is returned. */
  takeDue(now: number): string[] {
    const due: string[] = [];
    for (const [key, chunk] of this.#chunks) {
      if (chunk.dirtySince < 0 || now - chunk.dirtySince < this.#debounceMs) continue;
      chunk.dirtySince = -1;
      due.push(key);
      if (chunk.items.size === 0) this.#chunks.delete(key);
    }
    return due;
  }

  /** Every item of a Chunk, owners in insertion order. */
  itemsOf(chunk: string): StaticItem<M>[] {
    const state = this.#chunks.get(chunk);
    if (state === undefined) return [];
    const items: StaticItem<M>[] = [];
    for (const list of state.items.values()) items.push(...list);
    return items;
  }

  /** True while any Chunk waits for its rebuild. */
  get dirty(): boolean {
    for (const chunk of this.#chunks.values()) if (chunk.dirtySince >= 0) return true;
    return false;
  }
}
