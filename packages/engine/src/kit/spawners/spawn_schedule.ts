/**
 * The Spawner schedule (M16 contract §11, GPK-13): a pure, deterministic function that decides once
 * per Tick whether a Spawner spawns and where. The kit's offline System and the server's Spawners
 * (`Rooms/Room.Spawners.cs`) run the same algorithm; `schemas/fixtures/spawn-schedule.json` holds
 * the shared vectors both test suites check.
 *
 * ## Algorithm (bit-identical in TS and C#)
 *
 * Time: `ticks(s) = floor(s × tickRateHz + 0.5)` (float64). `input.tick` counts Ticks since the
 * Spawner started (0 on the first call); the caller calls once per Tick, in order.
 *
 * Initial state: `spawned = 0`, `wave = 0`, `waveSpawned = 0`, `lastAlive = 0`, `done = false`,
 * `readyAtTick = ticks(startDelayS) + (waves non-empty ? ticks(waves[0].delayS) : 0)`.
 *
 * Each call, with `alive` = the Spawner's spawned Entities that still exist (the caller counts them
 * before this Tick's spawn):
 *
 * 1. Reset the decision: no spawn, `spawnIndex` −1, `pointIndex` −1, offset (0, 0, 0),
 *    `wave` = state.wave, `waveStarted` false.
 * 2. Without waves, when `alive < lastAlive` (a spawned Entity is gone): `readyAtTick =
 *    max(readyAtTick, tick + ticks(respawnS))`. Then `lastAlive = alive` (always).
 * 3. When `done`: stop.
 * 4. When `total > 0` and `spawned ≥ total`: `done = true`, stop.
 * 5. With waves, when `waveSpawned ≥ waves[wave].count`: while `alive > 0` stop (the wave is still
 *    fighting); else `wave += 1`, `waveSpawned = 0`; when `wave` = the number of waves `done = true`
 *    and stop; else `readyAtTick = max(readyAtTick, tick + ticks(waves[wave].delayS))` and the
 *    decision's `wave` = the new wave. Continue.
 * 6. When `input.active` is false (`enabled` false or its Signal off): stop.
 * 7. When `alive ≥ maxAlive`: stop.
 * 8. When `tick < readyAtTick`: stop.
 * 9. Spawn: `spawnIndex = spawned`. With points, `pointIndex = spawnIndex mod points.length` and the
 *    offset is that point (round-robin from index 0); otherwise `pointIndex = −1` and the offset is
 *    {@link spawnAreaOffset}. `waveStarted` = waves non-empty and `waveSpawned = 0`. Then
 *    `spawned += 1`, with waves `waveSpawned += 1`, `lastAlive = alive + 1`, and when `total > 0`
 *    and `spawned ≥ total`, `done = true`.
 *
 * At most one spawn per Tick. Without waves, the respawn delay applies only after an Entity is
 * gone; the initial fill spawns one per Tick up to `maxAlive`. With waves, `respawnS` is not used:
 * a wave spawns its `count` (one per Tick, at most `maxAlive` alive), and the next wave starts
 * `delayS` after every Entity of the current one is gone.
 *
 * Area offsets: `random = SeededRandom(deriveSeed(0, "<seed>/<spawnIndex>"))` (the seed and index as
 * decimal integers; C#: `new SeededRandom(SeedDerivation.DeriveSeed(0, $"{seed}/{index}"))`), then
 * `x = random.range(−area.x, area.x)`, `y = random.range(−area.y, area.y)`, `z = random.range(−area.z,
 * area.z)` in that order (three draws even when an extent is 0).
 *
 * Allocates only when spawning in an area (the seed string and the generator).
 *
 * @module
 */

import { deriveSeed, SeededRandom, type Vec3 } from "@toyart/core";

/** The Spawner fields the schedule reads (the `spawner` Component's data fits). */
export interface SpawnScheduleConfig {
  /** Offsets from the Spawner (≤ 16); empty → area. */
  readonly points: readonly Readonly<Vec3>[];
  /** Half extents of the spawn box when `points` is empty (m). */
  readonly area: Readonly<Vec3>;
  readonly maxAlive: number;
  /** 0 = unlimited. */
  readonly total: number;
  readonly respawnS: number;
  readonly startDelayS: number;
  readonly waves: readonly { readonly count: number; readonly delayS: number }[];
  /** Area positions come from `"<seed>/<spawnIndex>"`. */
  readonly seed: number;
}

/** A Spawner's schedule state; owned and kept by the caller between Ticks. */
export interface SpawnScheduleState {
  /** Spawns so far (the next spawn index). */
  spawned: number;
  /** The current wave index (0 without waves). */
  wave: number;
  /** Spawns of the current wave. */
  waveSpawned: number;
  /** The first Tick the next spawn may happen. */
  readyAtTick: number;
  /** `alive` as of the last call plus that call's spawn. */
  lastAlive: number;
  /** True once the Spawner will never spawn again (total reached, last wave cleared). */
  done: boolean;
}

/** One Tick's input. */
export interface SpawnScheduleInput {
  /** Ticks since the Spawner started (0 on the first call). */
  readonly tick: number;
  /** Spawned Entities of this Spawner that still exist, before this Tick's spawn. */
  readonly alive: number;
  /** `enabled`, and the Spawner's Signal on (or no Signal). */
  readonly active: boolean;
  readonly tickRateHz: number;
}

/** One Tick's decision (reused by the caller: `out`). */
export interface SpawnDecision {
  spawn: boolean;
  /** The spawn index (`spawnedBy.index`), or −1. */
  spawnIndex: number;
  /** The point used, or −1 for an area position (or no spawn). */
  pointIndex: number;
  /** Offset from the Spawner (m). */
  readonly offset: Vec3;
  /** The current wave index (0 without waves). */
  wave: number;
  /** True on the first spawn of a wave. */
  waveStarted: boolean;
  /** True once the Spawner is done. */
  done: boolean;
}

/** `floor(seconds × tickRateHz + 0.5)`: seconds as whole Ticks (the same rounding in C#). */
export function secondsToTicks(seconds: number, tickRateHz: number): number {
  return Math.floor(seconds * tickRateHz + 0.5);
}

/** The state before the first call. */
export function createSpawnScheduleState(
  config: SpawnScheduleConfig,
  tickRateHz: number,
): SpawnScheduleState {
  const firstWaveDelay = config.waves.length > 0
    ? secondsToTicks(config.waves[0].delayS, tickRateHz)
    : 0;
  return {
    spawned: 0,
    wave: 0,
    waveSpawned: 0,
    readyAtTick: secondsToTicks(config.startDelayS, tickRateHz) + firstWaveDelay,
    lastAlive: 0,
    done: false,
  };
}

/** A fresh decision object for `out`. */
export function createSpawnDecision(): SpawnDecision {
  return {
    spawn: false,
    spawnIndex: -1,
    pointIndex: -1,
    offset: { x: 0, y: 0, z: 0 },
    wave: 0,
    waveStarted: false,
    done: false,
  };
}

/** Decides this Tick's spawn (see the module doc for the exact rules); updates `state`, fills `out`. */
export function spawnSchedule(
  config: SpawnScheduleConfig,
  state: SpawnScheduleState,
  input: SpawnScheduleInput,
  out: SpawnDecision,
): SpawnDecision {
  out.spawn = false;
  out.spawnIndex = -1;
  out.pointIndex = -1;
  out.offset.x = 0;
  out.offset.y = 0;
  out.offset.z = 0;
  out.wave = state.wave;
  out.waveStarted = false;
  const { tick, alive, tickRateHz } = input;
  const waves = config.waves;
  if (waves.length === 0 && alive < state.lastAlive) {
    state.readyAtTick = Math.max(
      state.readyAtTick,
      tick + secondsToTicks(config.respawnS, tickRateHz),
    );
  }
  state.lastAlive = alive;
  if (!state.done && config.total > 0 && state.spawned >= config.total) state.done = true;
  if (state.done || !advanceWave(config, state, input)) return finish(state, out);
  out.wave = state.wave;
  if (!input.active || alive >= config.maxAlive || tick < state.readyAtTick) {
    return finish(state, out);
  }
  const index = state.spawned;
  out.spawn = true;
  out.spawnIndex = index;
  if (config.points.length > 0) {
    out.pointIndex = index % config.points.length;
    const point = config.points[out.pointIndex];
    out.offset.x = point.x;
    out.offset.y = point.y;
    out.offset.z = point.z;
  } else {
    spawnAreaOffset(config, index, out.offset);
  }
  out.waveStarted = waves.length > 0 && state.waveSpawned === 0;
  state.spawned += 1;
  if (waves.length > 0) state.waveSpawned += 1;
  state.lastAlive = alive + 1;
  if (config.total > 0 && state.spawned >= config.total) state.done = true;
  return finish(state, out);
}

/**
 * Step 5: moves to the next wave when the current one is spawned and cleared. False when this Tick
 * must not spawn (the wave is still alive, or the last wave was cleared and the Spawner is done).
 */
function advanceWave(
  config: SpawnScheduleConfig,
  state: SpawnScheduleState,
  input: SpawnScheduleInput,
): boolean {
  const waves = config.waves;
  if (waves.length === 0 || state.waveSpawned < waves[state.wave].count) return true;
  if (input.alive > 0) return false;
  state.wave += 1;
  state.waveSpawned = 0;
  if (state.wave >= waves.length) {
    state.done = true;
    return false;
  }
  state.readyAtTick = Math.max(
    state.readyAtTick,
    input.tick + secondsToTicks(waves[state.wave].delayS, input.tickRateHz),
  );
  return true;
}

function finish(state: SpawnScheduleState, out: SpawnDecision): SpawnDecision {
  out.done = state.done;
  return out;
}

/**
 * The area offset of spawn `spawnIndex`: three draws (x, y, z) of
 * `SeededRandom(deriveSeed(0, "<seed>/<spawnIndex>")).range(−extent, extent)`.
 */
export function spawnAreaOffset(
  config: Pick<SpawnScheduleConfig, "area" | "seed">,
  spawnIndex: number,
  out: Vec3,
): Vec3 {
  const random = new SeededRandom(deriveSeed(0, `${config.seed}/${spawnIndex}`));
  out.x = random.range(-config.area.x, config.area.x);
  out.y = random.range(-config.area.y, config.area.y);
  out.z = random.range(-config.area.z, config.area.z);
  return out;
}
