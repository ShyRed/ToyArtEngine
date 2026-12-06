/**
 * The Spawner schedule against the shared vectors of `schemas/fixtures/spawn-schedule.json` (M16
 * contract §11), which the C# server Spawners check too, plus the rules the vectors rest on.
 *
 * Needs --allow-read (the fixture).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  createSpawnDecision,
  createSpawnScheduleState,
  secondsToTicks,
  spawnAreaOffset,
  spawnSchedule,
  type SpawnScheduleConfig,
} from "./spawn_schedule.ts";

interface ExpectedSpawn {
  readonly tick: number;
  readonly spawnIndex: number;
  readonly pointIndex: number;
  readonly wave: number;
  readonly waveStarted: boolean;
  readonly offsetMm: readonly [number, number, number];
}

interface ScheduleVector {
  readonly name: string;
  readonly tickRateHz: number;
  readonly ticks: number;
  readonly config: SpawnScheduleConfig;
  readonly despawns: readonly (readonly [number, number])[];
  readonly inactive: readonly (readonly [number, number])[];
  readonly expect: readonly ExpectedSpawn[];
  readonly doneAtTick: number | null;
}

const fixture = JSON.parse(
  await Deno.readTextFile(
    new URL("../../../../../schemas/fixtures/spawn-schedule.json", import.meta.url),
  ),
) as { readonly vectors: readonly ScheduleVector[] };

/** Millimetres as the fixture rounds them. */
function mm(value: number): number {
  return Math.floor(value * 1000 + 0.5);
}

/** Replays one vector with the fixture's harness rules. */
function replay(vector: ScheduleVector): { spawns: ExpectedSpawn[]; doneAtTick: number | null } {
  const state = createSpawnScheduleState(vector.config, vector.tickRateHz);
  const decision = createSpawnDecision();
  const spawns: ExpectedSpawn[] = [];
  let alive = 0;
  let doneAtTick: number | null = null;
  for (let tick = 0; tick < vector.ticks; tick++) {
    for (const [at, count] of vector.despawns) if (at === tick) alive = Math.max(0, alive - count);
    const active = !vector.inactive.some(([from, to]) => tick >= from && tick < to);
    spawnSchedule(
      vector.config,
      state,
      { tick, alive, active, tickRateHz: vector.tickRateHz },
      decision,
    );
    if (decision.spawn) {
      alive += 1;
      spawns.push({
        tick,
        spawnIndex: decision.spawnIndex,
        pointIndex: decision.pointIndex,
        wave: decision.wave,
        waveStarted: decision.waveStarted,
        offsetMm: [mm(decision.offset.x), mm(decision.offset.y), mm(decision.offset.z)],
      });
    }
    if (decision.done && doneAtTick === null) doneAtTick = tick;
  }
  return { spawns, doneAtTick };
}

Deno.test("the shared fixture has at least 8 vectors", () => {
  assertEquals(fixture.vectors.length >= 8, true);
});

for (const vector of fixture.vectors) {
  Deno.test(`spawn schedule vector: ${vector.name}`, () => {
    const { spawns, doneAtTick } = replay(vector);
    assertEquals(spawns, vector.expect);
    assertEquals(doneAtTick, vector.doneAtTick);
  });
}

Deno.test("secondsToTicks rounds half up at the Tick rate", () => {
  assertEquals(secondsToTicks(0.25, 20), 5);
  assertEquals(secondsToTicks(0.2583, 60), 15);
  assertEquals(secondsToTicks(0.025, 20), 1);
  assertEquals(secondsToTicks(0, 60), 0);
});

Deno.test("area offsets are deterministic per seed and index and stay inside the box", () => {
  const config = { area: { x: 2, y: 0.5, z: 1 }, seed: 9 };
  const a = spawnAreaOffset(config, 3, { x: 0, y: 0, z: 0 });
  const b = spawnAreaOffset(config, 3, { x: 0, y: 0, z: 0 });
  assertEquals(a, b);
  assertEquals(Math.abs(a.x) <= 2 && Math.abs(a.y) <= 0.5 && Math.abs(a.z) <= 1, true);
  const other = spawnAreaOffset(config, 4, { x: 0, y: 0, z: 0 });
  assertEquals(other.x === a.x && other.z === a.z, false);
});

Deno.test("at most one spawn per Tick, never above maxAlive", () => {
  const config: SpawnScheduleConfig = {
    points: [{ x: 0, y: 0, z: 0 }],
    area: { x: 0, y: 0, z: 0 },
    maxAlive: 2,
    total: 0,
    respawnS: 0,
    startDelayS: 0,
    waves: [],
    seed: 0,
  };
  const state = createSpawnScheduleState(config, 20);
  const decision = createSpawnDecision();
  let alive = 0;
  for (let tick = 0; tick < 10; tick++) {
    spawnSchedule(config, state, { tick, alive, active: true, tickRateHz: 20 }, decision);
    if (decision.spawn) alive += 1;
    assertEquals(alive <= 2, true);
  }
  assertEquals(state.spawned, 2);
});
