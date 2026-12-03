/**
 * The ring centre (M13 §5, WLD-09): the Chunk the Streaming Rings are centred on. It moves to the
 * Player's Chunk only once the Player is more than {@link RING_HYSTERESIS_M} outside the current
 * centre Chunk, so walking along a Chunk border does not stream Chunks in and out.
 *
 * M13 seed: the public types; stream C implements the bodies.
 *
 * @module
 */

import type { ChunkKey } from "../chunks/chunk_key.ts";

/** Ring centre hysteresis, m (TUNED). */
export const RING_HYSTERESIS_M = 16;

/** The Chunk the rings are centred on; moves to the Player's Chunk once the Player is more than hysteresisM outside the current one. */
export class RingCenter {
  /** @param hysteresisM Distance outside the centre Chunk before it moves, m (default {@link RING_HYSTERESIS_M}). */
  constructor(hysteresisM: number = RING_HYSTERESIS_M) {
    void hysteresisM;
  }

  /** Follows a position; true when the centre moved. */
  update(position: Readonly<{ x: number; z: number }>): boolean {
    void position;
    throw new Error("M13: not implemented");
  }

  /** Jumps to the position's Chunk (teleports, first placement). */
  reset(position: Readonly<{ x: number; z: number }>): void {
    void position;
    throw new Error("M13: not implemented");
  }

  /** The current centre Chunk. */
  get key(): ChunkKey {
    throw new Error("M13: not implemented");
  }
}
