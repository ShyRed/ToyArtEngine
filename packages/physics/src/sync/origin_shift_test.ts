/**
 * Floating Origin shifts (PHY-16 seam; M02 contract §7.2): a Recenter moves every body and static
 * collider by the origin delta before anything else; World Positions, velocities and contacts stay.
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { FloatingOrigin, Vec3 } from "@toyart/core";
import type { RapierBackend } from "../backend/rapier_backend.ts";
import type { PhysicsWorldState } from "../physics_world_state.ts";
import {
  physicsTestBox,
  physicsTestFloor,
  physicsTestRapierSimulation,
} from "../testing/physics_test_plugin.ts";

/** Move the origin like a Recenter would (test Simulation sets it directly). */
function recenter(origin: FloatingOrigin, to: Vec3): void {
  const mutable = origin as { position: Vec3; version: number };
  mutable.position = { x: to.x, y: to.y, z: to.z };
  mutable.version++;
}

Deno.test("a Recenter shifts Rapier, keeps World Positions, velocities and queries", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const physics = world.resource("physics");
  physicsTestFloor(world);
  const resting = physicsTestBox(world, { x: 2, y: 0.5, z: 0 });
  const sliding = physicsTestBox(world, { x: -3, y: 0.5, z: 0 }, {
    rigidBody: { kind: "dynamic", velocity: { x: 0, y: 0, z: 2 }, canSleep: false },
    collider: { shape: { kind: "box" }, layer: "prop", friction: 0 },
  });
  physics.settle();
  simulation.step(30);
  const before = { ...resting.transform.position };
  const slidingVelocity = sliding.rigidBody.velocity.z;
  recenter(world.resource("floatingOrigin"), { x: 500, y: 0, z: -250 });
  simulation.step(1);
  assertAlmostEquals(resting.transform.position.x, before.x, 1e-3);
  assertAlmostEquals(resting.transform.position.y, before.y, 1e-3);
  assertAlmostEquals(sliding.rigidBody.velocity.z, slidingVelocity, 0.05);
  const backend = (physics as PhysicsWorldState).backend as RapierBackend;
  const body = backend.slotOf(resting.id)!.body!;
  assertAlmostEquals(body.translation().x, before.x - 500, 1e-3, "Rapier holds origin-relative");
  const hit = physics.raycast({ x: 2, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 10);
  assert(hit !== null);
  assertEquals(hit.entity, resting.id);
  assertAlmostEquals(hit.point.y, 1, 1e-3, "hit point is a World Position");
  simulation.dispose();
});
