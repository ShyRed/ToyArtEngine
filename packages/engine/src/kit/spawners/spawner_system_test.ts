/**
 * Offline Spawners (M16 contract §11): the Prefab is preloaded, roots spawn round-robin over the
 * points with `spawnedBy`, `maxAlive` and `respawnS` hold, a despawned root frees its slot, waves
 * emit `waveStarted`, a disabled Spawner waits, a Spawner with no points and no area logs
 * TAE9032, and one waiting on a Signal no source drives logs TAE9033 once per name.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { createGame } from "../../create_game.ts";
import type { HeadlessGame } from "../../game.ts";
import { memoryContent } from "../../testing/memory_content.ts";
import { resolveKitOptions } from "../kit_options.ts";
import { createSignalsPlugin } from "../signals/signals_plugin.ts";
import { createSpawnersPlugin } from "./spawners_plugin.ts";

const GEAR_PREFAB = {
  type: "prefab",
  formatVersion: 1,
  id: "prefab.gear",
  componentVersions: { transform: 1 },
  entities: [{ id: "root", transform: {} }],
};

async function spawnerGame(options: { signals?: boolean } = {}): Promise<HeadlessGame> {
  const content = await memoryContent([GEAR_PREFAB]);
  const kit = resolveKitOptions();
  const game = createGame({
    headless: true,
    assets: content.assets,
    plugins: options.signals
      ? [createSignalsPlugin(kit), createSpawnersPlugin(kit)]
      : [createSpawnersPlugin(kit)],
  });
  await game.start();
  return game;
}

/** Spawned roots of the gear Prefab, oldest first. */
function gears(game: HeadlessGame) {
  return game.world.entities
    .filter((entity) => (entity as { spawnedBy?: unknown }).spawnedBy !== undefined)
    .sort((a, b) => a.id - b.id);
}

/** Spawns a Spawner and lets its preload finish. */
async function addSpawner(game: HeadlessGame, spawner: Record<string, unknown>) {
  const entity = game.world.spawn({
    transform: { position: { x: 10, y: 0, z: 0 } },
    spawner: { prefab: "prefab.gear", ...spawner },
  } as never);
  game.world.flush();
  game.step(1);
  await game.assets.preload(["prefab.gear"]);
  return entity;
}

Deno.test("a Spawner fills maxAlive round-robin over its points, then respawns after respawnS", async () => {
  const game = await spawnerGame();
  try {
    const reader = game.events.reader("spawned");
    const spawner = await addSpawner(game, {
      points: [{ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 2 }],
      maxAlive: 3,
      respawnS: 1,
    });
    game.step(10);
    const spawned = gears(game);
    assertEquals(spawned.length, 3);
    assertEquals(spawned.map((entity) => entity.transform!.position), [
      { x: 11, y: 0, z: 0 },
      { x: 10, y: 0, z: 2 },
      { x: 11, y: 0, z: 0 },
    ]);
    assertEquals(
      spawned.map((entity) => (entity as { spawnedBy?: { index: number } }).spawnedBy!.index),
      [0, 1, 2],
    );
    assertEquals(reader.read().every((event) => event.spawner === spawner.id), true);
    game.world.despawn(spawned[0]);
    game.world.flush();
    const tickRate = game.time.tickRate;
    game.step(tickRate - 2);
    assertEquals(gears(game).length, 2, "waits respawnS");
    game.step(3);
    assertEquals(gears(game).length, 3);
  } finally {
    game.stop();
  }
});

Deno.test("waves emit waveStarted; a disabled Spawner waits", async () => {
  const game = await spawnerGame();
  try {
    const waves = game.events.reader("waveStarted");
    const spawner = await addSpawner(game, {
      points: [{ x: 0, y: 0, z: 0 }],
      maxAlive: 5,
      waves: [{ count: 2, delayS: 0 }, { count: 1, delayS: 0 }],
      enabled: false,
    });
    game.step(5);
    assertEquals(gears(game).length, 0);
    game.world.get(spawner.id)!.spawner!.enabled = true;
    game.step(5);
    assertEquals(gears(game).length, 2);
    for (const gear of gears(game)) game.world.despawn(gear);
    game.world.flush();
    game.step(5);
    assertEquals(gears(game).length, 1);
    assertEquals(waves.read().map((event) => event.wave), [0, 1]);
  } finally {
    game.stop();
  }
});

Deno.test("a Spawner without points and with a zero area logs TAE9032 once", async () => {
  const game = await spawnerGame();
  const logs = captureLogs();
  try {
    await addSpawner(game, { area: { x: 0, y: 0, z: 0 } });
    game.step(5);
    assertEquals(gears(game).length, 0);
    assertEquals(logs.records.filter((record) => record.code === "TAE9032").length, 1);
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("a Spawner waiting on a Signal no source drives logs TAE9033 once per name", async () => {
  for (const signals of [false, true]) {
    const game = await spawnerGame({ signals });
    const logs = captureLogs();
    try {
      await addSpawner(game, { signal: "ghost", points: [{ x: 1, y: 0, z: 0 }] });
      await addSpawner(game, { signal: "ghost", points: [{ x: 2, y: 0, z: 0 }] });
      game.step(5);
      assertEquals(gears(game).length, 0);
      assertEquals(logs.records.filter((record) => record.code === "TAE9033").length, 1);
      if (signals) {
        game.world.resource("signals").set("ghost", true);
        game.step(2);
        assertEquals(gears(game).length > 0, true, "a driven Signal starts the Spawner");
      }
    } finally {
      logs.dispose();
      game.stop();
    }
  }
});

Deno.test("a Spawner whose Signal is driven does not warn", async () => {
  const game = await spawnerGame({ signals: true });
  const logs = captureLogs();
  try {
    game.world.resource("signals").set("bell", true);
    await addSpawner(game, { signal: "bell", points: [{ x: 1, y: 0, z: 0 }] });
    game.step(5);
    assertEquals(gears(game).length > 0, true);
    assertEquals(logs.records.filter((record) => record.code === "TAE9033").length, 0);
  } finally {
    logs.dispose();
    game.stop();
  }
});
