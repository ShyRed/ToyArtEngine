/**
 * The ring centre (M13 §5, WLD-09): the Chunk the Streaming Rings are centred on. It moves to the
 * Player's Chunk only once the Player is more than {@link RING_HYSTERESIS_M} outside the current
 * centre Chunk, so walking along a Chunk border does not stream Chunks in and out.
 *
 * Before the first `update` or `reset` the centre is Chunk (0, 0) and the first `update` jumps to
 * the position's Chunk. `update` allocates nothing.
 *
 * @module
 */

import {
  CHUNK_SIZE_M,
  type ChunkKey,
  chunkKeyOf,
  type MutableChunkKey,
} from "../chunks/chunk_key.ts";

/** Ring centre hysteresis, m (TUNED). */
export const RING_HYSTERESIS_M = 16;

/** The Chunk the rings are centred on; moves to the Player's Chunk once the Player is more than hysteresisM outside the current one. */
export class RingCenter {
  readonly #hysteresisM: number;
  readonly #key: MutableChunkKey = { x: 0, z: 0 };
  #placed = false;

  /** @param hysteresisM Distance outside the centre Chunk before it moves, m (default {@link RING_HYSTERESIS_M}); ≥ 0. */
  constructor(hysteresisM: number = RING_HYSTERESIS_M) {
    if (!Number.isFinite(hysteresisM) || hysteresisM < 0) {
      throw new RangeError(
        `RingCenter: hysteresisM must be a finite number ≥ 0, got ${hysteresisM}`,
      );
    }
    this.#hysteresisM = hysteresisM;
  }

  /** Follows a position; true when the centre moved (always true for the first call). */
  update(position: Readonly<{ x: number; z: number }>): boolean {
    if (!this.#placed) {
      this.reset(position);
      return true;
    }
    const h = this.#hysteresisM;
    const minX = this.#key.x * CHUNK_SIZE_M - h;
    const minZ = this.#key.z * CHUNK_SIZE_M - h;
    const maxX = (this.#key.x + 1) * CHUNK_SIZE_M + h;
    const maxZ = (this.#key.z + 1) * CHUNK_SIZE_M + h;
    if (position.x >= minX && position.x <= maxX && position.z >= minZ && position.z <= maxZ) {
      return false;
    }
    const oldX = this.#key.x;
    const oldZ = this.#key.z;
    chunkKeyOf(position, this.#key);
    return oldX !== this.#key.x || oldZ !== this.#key.z;
  }

  /** Jumps to the position's Chunk (teleports, first placement). */
  reset(position: Readonly<{ x: number; z: number }>): void {
    chunkKeyOf(position, this.#key);
    this.#placed = true;
  }

  /** True once `update` or `reset` placed the centre. */
  get placed(): boolean {
    return this.#placed;
  }

  /** The current centre Chunk (one object, updated in place). */
  get key(): ChunkKey {
    return this.#key;
  }
}
