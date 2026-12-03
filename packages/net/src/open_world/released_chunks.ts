/**
 * Released Chunks whose data stays cached (M13 §7.2): an LRU of {@link RELEASED_CHUNK_CACHE_SIZE}
 * Chunk Keys, oldest first. A Chunk pushed out of it loses its Critical Data, Edit Layer and
 * summary, so a return trip within the cache needs no new download. Internal module of
 * `realtime_chunks.ts`.
 *
 * @module
 */

import type { ChunkKey } from "@toyart/world";
import { RELEASED_CHUNK_CACHE_SIZE } from "./chunk_request_types.ts";

/** The LRU of released Chunks by Chunk id (`chunkKeyId`). */
export class ReleasedChunks {
  readonly #keys = new Map<number, ChunkKey>();
  readonly #evict: (key: ChunkKey) => void;

  /** `evict` drops a Chunk's cached data when it leaves the LRU. */
  constructor(evict: (key: ChunkKey) => void) {
    this.#evict = evict;
  }

  /** True while the Chunk is released and still cached. */
  has(id: number): boolean {
    return this.#keys.has(id);
  }

  /** The Chunk becomes the newest released one. Call `trim()` after a batch. */
  add(id: number, key: ChunkKey): void {
    this.#keys.delete(id);
    this.#keys.set(id, key);
  }

  /** The Chunk is wanted again: it leaves the LRU with its data. */
  delete(id: number): void {
    this.#keys.delete(id);
  }

  /** Evicts the oldest released Chunks beyond the cache size. */
  trim(): void {
    while (this.#keys.size > RELEASED_CHUNK_CACHE_SIZE) {
      const [id, key] = this.#keys.entries().next().value!;
      this.#keys.delete(id);
      this.#evict(key);
    }
  }

  /** Forgets every released Chunk without evicting (the caller clears the stores). */
  clear(): void {
    this.#keys.clear();
  }
}
