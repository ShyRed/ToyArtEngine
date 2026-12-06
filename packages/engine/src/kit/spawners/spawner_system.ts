/**
 * `kitSpawners.run` (M16 contract §11): the offline Spawners. Each `spawner` starts once its Prefab
 * is loaded (the System asks `game.assets.preload` on first sight), then calls the shared
 * {@link spawnSchedule} once per Tick with the number of its spawned roots still alive, spawns with
 * `spawnPrefab` at the Spawner's position plus the decided offset (the root gets `spawnedBy`), and
 * emits `spawned` and `waveStarted`. An Entity that despawns frees its slot.
 *
 * Online the System does nothing: the server runs the same schedule from the Level content. A
 * Spawner without points and with a zero area logs TAE9032 once and is skipped; one waiting on a
 * Signal no source drives logs TAE9033 once per name. Spawner offsets are World offsets (the
 * Spawner's rotation is not applied).
 *
 * @module
 */

import { defineSystem, type EntityId, type World } from "@toyart/core";
import { spawnPrefab } from "@toyart/world";
import { linkedGame } from "../../game_link.ts";
import { kitErrors } from "../kit_errors.ts";
import { isOnline } from "../kit_simulates_here.ts";
import type { Signals } from "../signals/signals_resource.ts";
import { warnIfSignalUndriven } from "../signals/undriven_signal.ts";
import { entityLabel, optionalResource } from "../npc/npc_world.ts";
import {
  createSpawnDecision,
  createSpawnScheduleState,
  spawnSchedule,
  type SpawnScheduleState,
} from "./spawn_schedule.ts";

/** One Spawner's runtime on this client. */
interface SpawnerRuntime {
  /** The Prefab the state was made for (a changed Prefab restarts the Spawner). */
  readonly prefab: string;
  /** The schedule state, created once the Prefab is loaded. */
  state: SpawnScheduleState | null;
  /** The Tick the schedule started. */
  startTick: number;
  /** Spawned roots (alive or not yet seen gone). */
  readonly spawned: EntityId[];
  /** True after TAE9032 was logged; the Spawner is skipped. */
  invalid: boolean;
  preloadRequested: boolean;
}

/** The `kitSpawners.run` System (its runtime is kept per World). */
export function createSpawnerSystem() {
  const runtimes = new WeakMap<World, Map<EntityId, SpawnerRuntime>>();
  const decision = createSpawnDecision();
  const at = { x: 0, y: 0, z: 0 };
  return defineSystem({
    phase: "tick",
    after: ["physicsWriteback"],
    doc:
      "Offline Spawners: spawns Prefabs at points or in an area by the shared schedule (M16 §11).",
    queries: { spawners: { with: ["spawner", "transform"] } },
    run(world, ctx) {
      if (isOnline(world)) return;
      let map = runtimes.get(world);
      if (map === undefined) runtimes.set(world, map = new Map());
      const tickRateHz = 1 / ctx.time.fixedDelta;
      const tick = ctx.time.tick;
      const signals = optionalResource<Signals>(world, "signals");
      const spawners = ctx.queries.spawners.entities;
      for (let i = 0; i < spawners.length; i++) {
        const entity = spawners[i];
        const config = entity.spawner;
        let runtime = map.get(entity.id);
        if (runtime === undefined || runtime.prefab !== config.prefab) {
          runtime = {
            prefab: config.prefab,
            state: null,
            startTick: 0,
            spawned: [],
            invalid: false,
            preloadRequested: false,
          };
          map.set(entity.id, runtime);
          if (config.points.length === 0 && isZero(config.area)) {
            runtime.invalid = true;
            ctx.log.error(kitErrors.invalidKitComponent({
              entity: entityLabel(entity),
              component: "spawner",
              problem: "has no points and a zero area",
            }));
          }
        }
        if (runtime.invalid || config.prefab === "") continue;
        if (runtime.state === null) {
          if (!world.resource("prefabs").has(config.prefab)) {
            if (!runtime.preloadRequested) {
              runtime.preloadRequested = true;
              void linkedGame(world)?.assets.preload([config.prefab]);
            }
            continue;
          }
          runtime.state = createSpawnScheduleState(config, tickRateHz);
          runtime.startTick = tick;
        }
        warnIfSignalUndriven(world, entity.id, config.signal, signals);
        const alive = countAlive(world, runtime.spawned);
        const active = config.enabled &&
          (config.signal === "" || (signals?.get(config.signal) ?? false));
        spawnSchedule(config, runtime.state, {
          tick: tick - runtime.startTick,
          alive,
          active,
          tickRateHz,
        }, decision);
        if (!decision.spawn) continue;
        const origin = entity.transform.position;
        at.x = origin.x + decision.offset.x;
        at.y = origin.y + decision.offset.y;
        at.z = origin.z + decision.offset.z;
        const root = spawnPrefab(world, config.prefab, {
          at,
          patch: { spawnedBy: { spawner: entity.id, index: decision.spawnIndex } } as never,
        });
        runtime.spawned.push(root);
        if (decision.waveStarted) {
          ctx.events.emit("waveStarted", { spawner: entity.id, wave: decision.wave });
        }
        ctx.events.emit("spawned", { spawner: entity.id, entity: root, wave: decision.wave });
      }
      if ((tick & 63) === 0) {
        for (const id of map.keys()) if (world.get(id) === undefined) map.delete(id);
      }
    },
  });
}

/** Drops spawned roots that are gone and returns how many are still alive. */
function countAlive(world: World, spawned: EntityId[]): number {
  let kept = 0;
  for (let i = 0; i < spawned.length; i++) {
    if (world.get(spawned[i]) !== undefined) spawned[kept++] = spawned[i];
  }
  spawned.length = kept;
  return kept;
}

function isZero(vector: { readonly x: number; readonly y: number; readonly z: number }): boolean {
  return vector.x === 0 && vector.y === 0 && vector.z === 0;
}
