/**
 * `applyHierarchy(world)` (M04 §2, §5.4): the `core.hierarchy` body callable outside phases, so
 * spawned document entries stand at their final World Positions before the next Tick.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createSimulation } from "../loop/simulation.ts";
import { applyHierarchy } from "./hierarchy_system.ts";

Deno.test("applyHierarchy writes child transforms at once, parents before children", () => {
  const simulation = createSimulation();
  const { world } = simulation;
  // The grandchild spawns first, so a single pass in spawn order would read a stale parent.
  const root = world.spawn({ transform: { position: { x: 10, y: 0, z: 0 } } });
  const child = world.spawn({ transform: {}, parent: { entity: root.id } });
  const grandchild = world.spawn({ transform: {}, parent: { position: { x: 0, y: 2, z: 0 } } });
  world.add(grandchild, "parent", { entity: child.id, position: { x: 0, y: 2, z: 0 } });
  world.add(child, "parent", { entity: root.id, position: { x: 1, y: 0, z: 0 } });
  applyHierarchy(world);
  assertEquals(child.transform.position, { x: 11, y: 0, z: 0 });
  assertEquals(grandchild.transform.position, { x: 11, y: 2, z: 0 });
  assertEquals(simulation.time.tick, 0, "no Tick ran");
  // core.hierarchy shares the cached order: a Tick keeps the same result.
  simulation.step(1);
  assertEquals(grandchild.transform.position, { x: 11, y: 2, z: 0 });
  simulation.dispose();
});
