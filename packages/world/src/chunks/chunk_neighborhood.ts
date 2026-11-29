/**
 * Chunk neighborhoods (WLD-08, M04 §8): the keys around a Chunk and the Chebyshev distance, written
 * into caller-owned arrays so Streaming Rings (M13) allocate nothing per Frame.
 *
 * @module
 */

import type { ChunkKey, MutableChunkKey } from "./chunk_key.ts";

/** Largest neighborhood radius. */
const MAX_RADIUS = 16;

/** Chebyshev distance in Chunks. */
export function chunkDistance(a: ChunkKey, b: ChunkKey): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z));
}

/**
 * Writes the (2r+1)^2 keys around center into out (rows z = -r..r, then x = -r..r), reusing out's
 * objects; returns the count. r is an integer 0..16.
 */
export function chunkNeighborhood(
  center: ChunkKey,
  radius: number,
  out: MutableChunkKey[],
): number {
  const r = Number.isInteger(radius) ? Math.min(Math.max(radius, 0), MAX_RADIUS) : 0;
  let count = 0;
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      let key = out[count];
      if (key === undefined) {
        key = { x: 0, z: 0 };
        out[count] = key;
      }
      key.x = center.x + dx;
      key.z = center.z + dz;
      count++;
    }
  }
  return count;
}
