/**
 * Example "pathfinding" headless: the garden grid blocks the hedges, `findPath` finds a route
 * around them, and the gardener walks to the well without crossing a blocked cell, rests and walks
 * back to the shed.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createNavMap, findPath } from "@toyart/engine/kit";
import type { Vec3 } from "@toyart/engine";
import { named, simulateUntil, startExample } from "../example_test_world.ts";
import { gardenGrid, pathfindingExample, SHED, WELL } from "./pathfinding.ts";

Deno.test("pathfinding: the garden grid has a path around both hedges", () => {
  const map = createNavMap();
  map.add("garden", gardenGrid());
  assertEquals(map.isWalkable(-3, 0), false, "the first hedge is blocked");
  assertEquals(map.isWalkable(3, 0), false, "the second hedge is blocked");
  const waypoints: Vec3[] = [];
  assertEquals(findPath(map, SHED, WELL, waypoints), "found");
  assertEquals(waypoints.at(-1), WELL, "ends exactly at the goal");
});

Deno.test("pathfinding: the gardener walks to the well around the hedges and back", async () => {
  const test = await startExample(pathfindingExample);
  try {
    const gardener = named(test, "gardener");
    const navMap = test.world.resource("navMap");
    let crossedBlocked = false;
    const reached = simulateUntil(test, () => {
      const { x, z } = gardener.transform!.position;
      if (!navMap.isWalkable(x, z)) crossedBlocked = true;
      return gardener.npcBrain!.state === "rest";
    }, 60 * 30);
    assert(reached, `still ${gardener.npcBrain!.state}`);
    assertEquals(crossedBlocked, false, "never on a blocked cell");
    const at = gardener.transform!.position;
    assert(Math.hypot(at.x - WELL.x, at.z - WELL.z) <= 0.45, JSON.stringify(at));
    assert(simulateUntil(test, () => gardener.npcBrain!.state === "done", 60 * 30), "home");
    assert(test.world.findByName("pebble0") !== undefined, "the path is marked");
  } finally {
    await test.dispose();
  }
});
