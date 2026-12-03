/**
 * The `chunkSummaries` store (M13 §7.2): the low-detail terrain of each Chunk in the low-detail ring
 * (a 17 × 17 `TerrainField` from `ChunkSummary`, edits already applied by the server), with its
 * revision and edit seq.
 *
 * M13 seed: the public types; stream C implements the bodies.
 *
 * @module
 */

import type { TerrainField } from "@toyart/core";
import type { ChunkKey } from "@toyart/world";

/** One Chunk Summary. */
export interface ChunkSummaryData {
  readonly key: ChunkKey;
  /** The Chunk's Critical Data revision. */
  readonly revision: number;
  /** The Chunk's last edit seq included in the terrain. */
  readonly editSeq: number;
  /** 17 samples per side (every 4th sample of the full terrain). */
  readonly terrain: TerrainField;
}

/** Low-detail Chunk terrains by Chunk Key (Resource `chunkSummaries`). */
export class ChunkSummaryStore {
  /** The Chunk's summary, or null. */
  get(key: ChunkKey): ChunkSummaryData | null {
    void key;
    throw new Error("M13: not implemented");
  }

  /** Every summary, written into out (cleared first) and returned. */
  chunks(out: ChunkSummaryData[] = []): ChunkSummaryData[] {
    void out;
    throw new Error("M13: not implemented");
  }

  /** Increments whenever a summary is added, replaced or removed. */
  get version(): number {
    throw new Error("M13: not implemented");
  }
}
