/**
 * Stand-ins for `@toyart/world`'s `recenterTarget`, `ChunkStreamer` and `FrameBudget` (M13 §5,
 * §6.1) for the engine's Open World tests: rings around the focus Chunk without hysteresis, and a
 * budget counted in units instead of milliseconds. Not exported from the package.
 *
 * Internal module.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type {
  ChunkBounds,
  ChunkKey,
  ChunkState,
  ChunkTransition,
  FloatingOriginOptions,
  FrameBudgetStats,
  StreamingRingRadii,
} from "@toyart/world";
import type { BudgetView, StreamerView } from "./open_world_sources.ts";

/** `recenterTarget` of §6.1. */
export function testRecenterTarget(
  origin: Readonly<Vec3>,
  focus: Readonly<Vec3>,
  options: FloatingOriginOptions = {},
): Vec3 | null {
  const threshold = options.threshold ?? 1000;
  const tile = options.tile ?? 1024;
  if (Math.abs(focus.x - origin.x) <= threshold && Math.abs(focus.z - origin.z) <= threshold) {
    return null;
  }
  return { x: Math.round(focus.x / tile) * tile, y: 0, z: Math.round(focus.z / tile) * tile };
}

/** Rings around the focus Chunk (no hysteresis), bounds respected. */
export class TestStreamer implements StreamerView {
  readonly rings: StreamingRingRadii;
  readonly bounds: ChunkBounds | null;
  #center: ChunkKey | null = null;
  readonly #states = new Map<string, ChunkState>();

  constructor(options: { rings?: StreamingRingRadii; bounds?: ChunkBounds | null } = {}) {
    this.rings = options.rings ?? { simulate: 1, render: 3, lowDetail: 6 };
    this.bounds = options.bounds ?? null;
  }

  get center(): ChunkKey {
    return this.#center ?? { x: 0, z: 0 };
  }

  update(position: Readonly<Vec3>, out: ChunkTransition[]): number {
    const key = { x: Math.floor(position.x / 64), z: Math.floor(position.z / 64) };
    if (this.#center !== null && this.#center.x === key.x && this.#center.z === key.z) return 0;
    return this.#moveTo(key, out);
  }

  teleport(position: Readonly<Vec3>, out: ChunkTransition[]): number {
    return this.#moveTo({ x: Math.floor(position.x / 64), z: Math.floor(position.z / 64) }, out);
  }

  stateOf(key: ChunkKey): ChunkState {
    return this.#states.get(`${key.x},${key.z}`) ?? "unloaded";
  }

  clampToBounds(position: Vec3): boolean {
    const b = this.bounds;
    if (b === null) return false;
    const x = Math.min(Math.max(position.x, b.minX * 64 + 0.5), (b.maxX + 1) * 64 - 0.5);
    const z = Math.min(Math.max(position.z, b.minZ * 64 + 0.5), (b.maxZ + 1) * 64 - 0.5);
    const moved = x !== position.x || z !== position.z;
    position.x = x;
    position.z = z;
    return moved;
  }

  #moveTo(center: ChunkKey, out: ChunkTransition[]): number {
    this.#center = center;
    const next = new Map<string, ChunkState>();
    const r = this.rings.lowDetail;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = center.x + dx, z = center.z + dz;
        const b = this.bounds;
        if (b !== null && (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ)) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dz));
        const state: ChunkState = d <= this.rings.simulate
          ? "simulate"
          : d <= this.rings.render
          ? "render"
          : "lowDetail";
        next.set(`${x},${z}`, state);
      }
    }
    out.length = 0;
    for (const [id, state] of next) {
      const from = this.#states.get(id) ?? "unloaded";
      if (from !== state) out.push({ key: keyOf(id), from, to: state });
    }
    for (const [id, from] of this.#states) {
      if (!next.has(id)) out.push({ key: keyOf(id), from, to: "unloaded" });
    }
    this.#states.clear();
    for (const [id, state] of next) this.#states.set(id, state);
    return out.length;
  }
}

function keyOf(id: string): ChunkKey {
  const [x, z] = id.split(",").map(Number);
  return { x, z };
}

/** A budget of `units` units per Frame (no wall clock). */
export class TestBudget implements BudgetView {
  units: number;
  #used = 0;
  readonly stats: FrameBudgetStats = {
    frames: 0,
    lastMs: 0,
    maxMs: 0,
    p95Ms: 0,
    overBudgetFrames: 0,
  };
  carried: number[] = [];

  constructor(units = 1000) {
    this.units = units;
  }

  begin(carriedMs = 0): void {
    this.#used = 0;
    this.carried.push(carriedMs);
  }

  hasTime(): boolean {
    return this.#used < this.units;
  }

  spend(ms: number): void {
    this.#used++;
    this.stats.lastMs += ms;
  }

  end(): void {
    this.stats.frames++;
  }
}
