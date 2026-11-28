/**
 * Spawn Points (WLD-14, M04 §6.7): only `atSpawnPoint` Entities move (a `playerInput` Entity
 * without the marker stays), the lowest EntityId wins among equal names, and a missing name keeps
 * authored positions (TAE7306 unless it is "default").
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs, createGame, defineLevel } from "@toyart/engine";
import { findSpawnPoint, placeAtSpawnPoint } from "./spawn_points.ts";

const level = defineLevel({
  name: "spawnTest",
  entities: [
    {
      name: { value: "door" },
      transform: { position: { x: 4, y: 0.5, z: -2 } },
      spawnPoint: { name: "door" },
    },
    {
      name: { value: "door2" },
      transform: { position: { x: 9, y: 0, z: 9 } },
      spawnPoint: { name: "door" },
    },
    { name: { value: "toy" }, transform: {}, atSpawnPoint: {} },
    { name: { value: "other" }, transform: {}, playerInput: {} },
  ],
});

Deno.test("placeAtSpawnPoint moves only atSpawnPoint Entities to the named Spawn Point", async () => {
  const game = createGame({ headless: true, level });
  await game.start();
  const world = game.world;
  const door = world.findByName("door")!;
  assertEquals(findSpawnPoint(world, "door"), door.id);
  assertEquals(placeAtSpawnPoint(world, "door"), 1);
  assertEquals(world.findByName("toy")!.transform!.position, { x: 4, y: 0.5, z: -2 });
  assertEquals(world.findByName("other")!.transform!.position, { x: 0, y: 0, z: 0 });
  game.stop();
});

Deno.test("a missing Spawn Point moves nothing and warns TAE7306 unless it is default", async () => {
  const game = createGame({ headless: true, level });
  await game.start();
  const logs = captureLogs();
  try {
    assertEquals(placeAtSpawnPoint(game.world, "default"), 0);
    assertEquals(logs.records.filter((record) => record.code === "TAE7306").length, 0);
    assertEquals(placeAtSpawnPoint(game.world, "window"), 0);
    assertEquals(logs.records.filter((record) => record.code === "TAE7306").length, 1);
  } finally {
    logs.dispose();
    game.stop();
  }
});
