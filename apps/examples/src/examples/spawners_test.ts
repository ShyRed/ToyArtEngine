/**
 * Example "spawners" headless: the nest fills to 3 beetles and refills 2 s after the broom sweeps
 * them; the hive waits for its Signal, then spawns its first Wave of 2.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { type EntityId, teleport } from "@toyart/engine";
import type { TestWorld } from "@toyart/engine/testing";
import { named, startExample, stepUntil } from "../example_test_world.ts";
import { spawnersExample } from "./spawners.ts";

/** Live beetles spawned by `spawner`. */
function beetlesOf(test: TestWorld, spawner: EntityId): number {
  return test.world.entities.filter((entity) => entity.spawnedBy?.spawner === spawner).length;
}

Deno.test("spawners: the nest keeps 3 beetles and refills after the broom", async () => {
  const test = await startExample(spawnersExample);
  try {
    const nest = named(test, "nest").id;
    assert(await stepUntil(test, () => beetlesOf(test, nest) === 3, 120), "filled to maxAlive");
    test.step(30);
    assertEquals(beetlesOf(test, nest), 3, "never more than maxAlive");
    teleport(test.world, test.player(), { x: -1, y: 0.5, z: 3.2 });
    test.step(2);
    test.press("interact");
    test.step(2);
    assertEquals(beetlesOf(test, nest), 0, "swept");
    test.stepSeconds(1.5);
    assertEquals(beetlesOf(test, nest), 0, "waits respawnS (2 s)");
    assert(await stepUntil(test, () => beetlesOf(test, nest) === 3, 60), "refilled");
  } finally {
    await test.dispose();
  }
});

Deno.test("spawners: the hive waits for its Signal, then spawns its first Wave", async () => {
  const test = await startExample(spawnersExample);
  try {
    const hive = named(test, "hive").id;
    test.stepSeconds(1);
    assertEquals(beetlesOf(test, hive), 0, "the hive Signal is off");
    teleport(test.world, test.player(), { x: 3, y: 0.5, z: 2.2 });
    test.step(2);
    test.press("interact");
    assert(await stepUntil(test, () => beetlesOf(test, hive) === 2, 120), "first Wave");
    assertEquals(test.events("waveStarted").filter((e) => e.spawner === hive).length, 1);
  } finally {
    await test.dispose();
  }
});
