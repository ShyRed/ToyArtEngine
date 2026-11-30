import { assertEquals } from "@std/assert";
import { createSimulation } from "../loop/simulation.ts";
import { syncHierarchy } from "./sync_hierarchy.ts";

Deno.test("syncHierarchy moves children with their parent without a Tick", () => {
  const simulation = createSimulation();
  const world = simulation.world;
  const parent = world.spawn({ transform: { position: { x: 1, y: 0, z: 0 } } });
  const child = world.spawn({
    transform: {},
    parent: { entity: parent.id, position: { x: 0, y: 2, z: 0 } },
  });
  const grandchild = world.spawn({
    transform: {},
    parent: { entity: child.id, position: { x: 0, y: 0, z: 3 } },
  });

  parent.transform.position.x = 10;
  syncHierarchy(world);

  assertEquals(simulation.time.tick, 0);
  assertEquals(child.transform.position, { x: 10, y: 2, z: 0 });
  assertEquals(grandchild.transform.position, { x: 10, y: 2, z: 3 });
});
