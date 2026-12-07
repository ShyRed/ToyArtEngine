/**
 * Per-World runtime state of the platformer enemy helpers (M16 contract §12) that is not Component
 * data: each patroller's home (where it was first seen, the origin of `pointA`/`pointB`) and the
 * stomps of the current Tick (so contact damage spares a Character that just stomped). Kept
 * outside the World in a WeakMap, so one Plugin object can serve several Games.
 *
 * @module
 */

import type { EntityId, Vec3, World } from "@toyart/core";

/** The enemies runtime of one World. */
export interface EnemiesRuntime {
  /** Patrol homes by Entity. */
  readonly homes: Map<EntityId, Vec3>;
  /** Stomps of {@link EnemiesRuntime.stompTick}: enemy and actor, flat pairs. */
  readonly stomps: EntityId[];
  /** The Tick `stomps` belongs to. */
  stompTick: number;
  /** The Tick `homes` was last swept of despawned Entities. */
  prunedTick: number;
}

const runtimes = new WeakMap<World, EnemiesRuntime>();

/** The enemies runtime of `world`, created on first use. */
export function enemiesRuntimeOf(world: World): EnemiesRuntime {
  let runtime = runtimes.get(world);
  if (runtime === undefined) {
    runtime = { homes: new Map(), stomps: [], stompTick: -1, prunedTick: 0 };
    runtimes.set(world, runtime);
  }
  return runtime;
}

/** Records that `actor` stomped `enemy` in Tick `tick`. */
export function recordStomp(
  runtime: EnemiesRuntime,
  tick: number,
  enemy: EntityId,
  actor: EntityId,
): void {
  if (runtime.stompTick !== tick) {
    runtime.stompTick = tick;
    runtime.stomps.length = 0;
  }
  runtime.stomps.push(enemy, actor);
}

/** True when `actor` stomped `enemy` in Tick `tick`. */
export function stompedThisTick(
  runtime: EnemiesRuntime,
  tick: number,
  enemy: EntityId,
  actor: EntityId,
): boolean {
  if (runtime.stompTick !== tick) return false;
  const stomps = runtime.stomps;
  for (let i = 0; i < stomps.length; i += 2) {
    if (stomps[i] === enemy && stomps[i + 1] === actor) return true;
  }
  return false;
}

/** Drops the runtime of `world` (Plugin teardown). */
export function disposeEnemiesRuntime(world: World): void {
  runtimes.delete(world);
}
