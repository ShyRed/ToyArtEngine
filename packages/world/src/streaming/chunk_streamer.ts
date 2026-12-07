/**
 * The Chunk streamer (M13 §5, WLD-09, WLD-18): desired Chunk states around a moving Player from the
 * Streaming Rings (Chebyshev distance from the ring centre), clipped to the Open World's bounds.
 *
 * - Desired state at distance d: d ≤ simulate → "simulate", d ≤ render → "render",
 *   d ≤ lowDetail → "lowDetail", else "unloaded"; outside the bounds always "unloaded".
 * - `update` writes upgrades first (to simulate, then render, then lowDetail), each by distance
 *   ascending, then downgrades (to render, then lowDetail, then unloaded, each by distance from
 *   the old centre ascending); no allocation in the steady state.
 *
 * - `setRings` (M18 §11: the Open World rings of the current Quality) changes the radii in place
 *   and writes the transitions around the unchanged centre in the same order.
 *
 * The desired state is a pure function of the ring centre, the radii and the bounds, so the
 * streamer keeps no per-Chunk table: a centre move compares the rings around the old and the new
 * centre.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import { CHUNK_SIZE_M, type ChunkKey } from "../chunks/chunk_key.ts";
import {
  type ChunkBounds,
  DEFAULT_STREAMING_RINGS,
  type StreamingRingRadii,
} from "../level/open_world_setting.ts";
import { RING_HYSTERESIS_M, RingCenter } from "./ring_center.ts";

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

/** States by rank: a higher rank is more loaded. */
const STATES: readonly ChunkState[] = ["unloaded", "lowDetail", "render", "simulate"];
/** The soft border inside the bounds, m (WLD-18). */
const BOUNDS_SOFT_BORDER_M = 0.5;

/** The writable form of the transitions the streamer writes into `out`. */
interface MutableTransition {
  key: { x: number; z: number };
  from: ChunkState;
  to: ChunkState;
}

/** Desired Chunk states around a moving Player (WLD-09, WLD-18). */
export class ChunkStreamer {
  #rings: StreamingRingRadii;
  readonly #bounds: ChunkBounds | null;
  readonly #center: RingCenter;
  /** The centre the last written transitions were computed for. */
  #cx = 0;
  #cz = 0;
  #placed = false;

  /** Creates a streamer; nothing is loaded until the first `update` or `teleport`. */
  constructor(options: ChunkStreamerOptions = {}) {
    this.#rings = options.rings ?? DEFAULT_STREAMING_RINGS;
    this.#bounds = options.bounds ?? null;
    this.#center = new RingCenter(options.hysteresisM ?? RING_HYSTERESIS_M);
  }

  /** Writes the state changes since the last call into out (reused objects), returns the count. */
  update(position: Readonly<Vec3>, out: ChunkTransition[]): number {
    if (!this.#center.update(position) && this.#placed) return 0;
    return this.#moveTo(out);
  }

  /** Resets the ring centre to the position's Chunk and writes the state changes; returns the count. */
  teleport(position: Readonly<Vec3>, out: ChunkTransition[]): number {
    this.#center.reset(position);
    return this.#moveTo(out);
  }

  /** The desired state of a Chunk. */
  stateOf(key: ChunkKey): ChunkState {
    if (!this.#placed) return "unloaded";
    return STATES[this.#rank(key.x, key.z, this.#cx, this.#cz)];
  }

  /** The ring centre Chunk ((0, 0) before the first update). */
  get center(): ChunkKey {
    return this.#center.key;
  }

  /** The ring radii. */
  get rings(): StreamingRingRadii {
    return this.#rings;
  }

  /**
   * Replaces the ring radii (M18 §11) and writes the state changes around the current centre into
   * out (reused objects): upgrades first, then downgrades, each by distance ascending; returns the
   * count. Before the first `update` or `teleport` it only stores the radii.
   */
  setRings(rings: StreamingRingRadii, out: ChunkTransition[]): number {
    const old = this.#rings;
    this.#rings = rings;
    if (!this.#placed) return 0;
    const cx = this.#cx;
    const cz = this.#cz;
    const radius = Math.max(old.lowDetail, rings.lowDetail);
    let count = 0;
    for (let pass = 0; pass < 2; pass++) {
      const upgrade = pass === 0;
      for (let d = 0; d <= radius; d++) {
        for (let i = -d; i <= d; i++) {
          for (let j = -d; j <= d; j++) {
            if (Math.max(Math.abs(i), Math.abs(j)) !== d) continue;
            const x = cx + i;
            const z = cz + j;
            const before = this.#rankWith(old, x, z, cx, cz);
            const after = this.#rankWith(rings, x, z, cx, cz);
            if (upgrade ? after > before : after < before) {
              count = write(out, count, x, z, before, after);
            }
          }
        }
      }
    }
    return count;
  }

  /** The bounds, or null when unbounded. */
  get bounds(): ChunkBounds | null {
    return this.#bounds;
  }

  /** Clamps a position into the bounds' soft border (the bounds rectangle shrunk by 0.5 m); true when it moved. */
  clampToBounds(position: Vec3): boolean {
    const bounds = this.#bounds;
    if (bounds === null) return false;
    const minX = bounds.minX * CHUNK_SIZE_M + BOUNDS_SOFT_BORDER_M;
    const minZ = bounds.minZ * CHUNK_SIZE_M + BOUNDS_SOFT_BORDER_M;
    const maxX = (bounds.maxX + 1) * CHUNK_SIZE_M - BOUNDS_SOFT_BORDER_M;
    const maxZ = (bounds.maxZ + 1) * CHUNK_SIZE_M - BOUNDS_SOFT_BORDER_M;
    const x = Math.min(maxX, Math.max(minX, position.x));
    const z = Math.min(maxZ, Math.max(minZ, position.z));
    if (x === position.x && z === position.z) return false;
    position.x = x;
    position.z = z;
    return true;
  }

  /** Writes the transitions from the last centre to the ring centre's current key. */
  #moveTo(out: ChunkTransition[]): number {
    const key = this.#center.key;
    const wasPlaced = this.#placed;
    const ox = this.#cx;
    const oz = this.#cz;
    const nx = key.x;
    const nz = key.z;
    if (wasPlaced && ox === nx && oz === nz) return 0;
    this.#placed = true;
    this.#cx = nx;
    this.#cz = nz;
    const radius = this.#rings.lowDetail;
    let count = 0;
    // Upgrades: to simulate, then render, then lowDetail; each by distance from the new centre.
    for (let target = 3; target >= 1; target--) {
      for (let d = 0; d <= radius; d++) {
        count = this.#ring(out, count, true, target, d, nx, nz, ox, oz, wasPlaced);
      }
    }
    if (!wasPlaced) return count;
    // Downgrades: to render, then lowDetail, then unloaded; by distance from the old centre.
    for (let target = 2; target >= 0; target--) {
      for (let d = 0; d <= radius; d++) {
        count = this.#ring(out, count, false, target, d, ox, oz, nx, nz, true);
      }
    }
    return count;
  }

  /**
   * Visits the Chunks at Chebyshev distance d around (ax, az) and writes a transition for each one
   * whose rank around (ax, az) differs from its rank around (bx, bz) as the pass wants: an upgrade
   * pass (a = new centre) writes Chunks whose new rank is `target` and above their old rank; a
   * downgrade pass (a = old centre) writes Chunks whose new rank is `target` and below the old one.
   */
  #ring(
    out: ChunkTransition[],
    count: number,
    upgrade: boolean,
    target: number,
    d: number,
    ax: number,
    az: number,
    bx: number,
    bz: number,
    bPlaced: boolean,
  ): number {
    if (d === 0) return this.#visit(out, count, upgrade, target, ax, az, ax, az, bx, bz, bPlaced);
    for (let i = -d; i <= d; i++) {
      count = this.#visit(out, count, upgrade, target, ax + i, az - d, ax, az, bx, bz, bPlaced);
      count = this.#visit(out, count, upgrade, target, ax + i, az + d, ax, az, bx, bz, bPlaced);
    }
    for (let j = -d + 1; j <= d - 1; j++) {
      count = this.#visit(out, count, upgrade, target, ax - d, az + j, ax, az, bx, bz, bPlaced);
      count = this.#visit(out, count, upgrade, target, ax + d, az + j, ax, az, bx, bz, bPlaced);
    }
    return count;
  }

  /** One Chunk of {@link #ring}. */
  #visit(
    out: ChunkTransition[],
    count: number,
    upgrade: boolean,
    target: number,
    x: number,
    z: number,
    ax: number,
    az: number,
    bx: number,
    bz: number,
    bPlaced: boolean,
  ): number {
    const rankA = this.#rank(x, z, ax, az);
    const rankB = bPlaced ? this.#rank(x, z, bx, bz) : 0;
    if (upgrade) {
      if (rankA !== target || rankB >= target) return count;
      return write(out, count, x, z, rankB, rankA);
    }
    if (rankB !== target || rankA <= target) return count;
    return write(out, count, x, z, rankA, rankB);
  }

  /** The rank of Chunk (x, z) around centre (cx, cz). */
  #rank(x: number, z: number, cx: number, cz: number): number {
    return this.#rankWith(this.#rings, x, z, cx, cz);
  }

  /** The rank of Chunk (x, z) around centre (cx, cz) with these radii. */
  #rankWith(rings: StreamingRingRadii, x: number, z: number, cx: number, cz: number): number {
    const bounds = this.#bounds;
    if (
      bounds !== null &&
      (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ)
    ) return 0;
    const d = Math.max(Math.abs(x - cx), Math.abs(z - cz));
    if (d <= rings.simulate) return 3;
    if (d <= rings.render) return 2;
    if (d <= rings.lowDetail) return 1;
    return 0;
  }
}

/** Writes transition `count` of out (reusing its object) and returns count + 1. */
function write(
  out: ChunkTransition[],
  count: number,
  x: number,
  z: number,
  from: number,
  to: number,
): number {
  let entry = out[count] as MutableTransition | undefined;
  if (entry === undefined) {
    entry = { key: { x: 0, z: 0 }, from: "unloaded", to: "unloaded" };
    out[count] = entry;
  }
  entry.key.x = x;
  entry.key.z = z;
  entry.from = STATES[from];
  entry.to = STATES[to];
  return count + 1;
}
