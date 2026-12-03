/**
 * The Chunk streamer (M13 §5, WLD-09, WLD-18): desired Chunk states around a moving Player from the
 * Streaming Rings (Chebyshev distance from the ring centre), clipped to the Open World's bounds.
 *
 * - Desired state at distance d: d ≤ simulate → "simulate", d ≤ render → "render",
 *   d ≤ lowDetail → "lowDetail", else "unloaded"; outside the bounds always "unloaded".
 * - `update` writes upgrades first (to simulate, then render, then lowDetail), each by distance
 *   ascending, then downgrades; no allocation in the steady state.
 *
 * M13 seed: the public types; stream C implements the bodies.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { ChunkKey } from "../chunks/chunk_key.ts";
import {
  type ChunkBounds,
  DEFAULT_STREAMING_RINGS,
  type StreamingRingRadii,
} from "../level/open_world_setting.ts";

/** The state of one Chunk around the Player: nothing, a summary terrain, full content, or full content with colliders. */
export type ChunkState = "unloaded" | "lowDetail" | "render" | "simulate";

/** One Chunk's state change. */
export interface ChunkTransition {
  readonly key: ChunkKey;
  readonly from: ChunkState;
  readonly to: ChunkState;
}

/** Options of a {@link ChunkStreamer}. */
export interface ChunkStreamerOptions {
  /** Default {@link DEFAULT_STREAMING_RINGS}. */
  readonly rings?: StreamingRingRadii;
  /** Default null (unbounded). */
  readonly bounds?: ChunkBounds | null;
  /** Ring centre hysteresis, m (default `RING_HYSTERESIS_M`). */
  readonly hysteresisM?: number;
}

/** Desired Chunk states around a moving Player (WLD-09, WLD-18). */
export class ChunkStreamer {
  readonly #rings: StreamingRingRadii;
  readonly #bounds: ChunkBounds | null;

  /** Creates a streamer; nothing is loaded until the first `update` or `teleport`. */
  constructor(options: ChunkStreamerOptions = {}) {
    this.#rings = options.rings ?? DEFAULT_STREAMING_RINGS;
    this.#bounds = options.bounds ?? null;
  }

  /** Writes the state changes since the last call into out (reused objects), returns the count. */
  update(position: Readonly<Vec3>, out: ChunkTransition[]): number {
    void position;
    void out;
    throw new Error("M13: not implemented");
  }

  /** Resets the ring centre to the position's Chunk and writes the state changes; returns the count. */
  teleport(position: Readonly<Vec3>, out: ChunkTransition[]): number {
    void position;
    void out;
    throw new Error("M13: not implemented");
  }

  /** The desired state of a Chunk. */
  stateOf(key: ChunkKey): ChunkState {
    void key;
    throw new Error("M13: not implemented");
  }

  /** The ring centre Chunk. */
  get center(): ChunkKey {
    throw new Error("M13: not implemented");
  }

  /** The ring radii. */
  get rings(): StreamingRingRadii {
    return this.#rings;
  }

  /** The bounds, or null when unbounded. */
  get bounds(): ChunkBounds | null {
    return this.#bounds;
  }

  /** Clamps a position into the bounds' soft border (the bounds rectangle shrunk by 0.5 m); true when it moved. */
  clampToBounds(position: Vec3): boolean {
    void position;
    throw new Error("M13: not implemented");
  }
}
