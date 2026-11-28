/**
 * Scene queries (PHY-05; M02 contract §4.5, invariant P4): Entities and World Positions with a
 * non-zero Floating Origin, layers, cached inline layer arrays, exclude, sensors, staleness, full
 * box sizes, shape casts and TAE6301.
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { type EntityId, isToyArtError, type ToyArtError, type Vec3 } from "@toyart/core";
import type { PhysicsWorldState } from "../physics_world_state.ts";
import {
  physicsTestBox,
  physicsTestFloor,
  physicsTestRapierSimulation,
} from "../testing/physics_test_plugin.ts";

const DOWN = { x: 0, y: -1, z: 0 };

Deno.test("raycast returns the Entity, World Positions and the normal with a non-zero origin", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const origin = world.resource("floatingOrigin") as { position: Vec3; version: number };
  origin.position = { x: 1000, y: 0, z: -500 };
  origin.version++;
  const floor = world.spawn({
    transform: { position: { x: 1000, y: -0.5, z: -500 } },
    collider: { shape: { kind: "box", size: { x: 10, y: 1, z: 10 } } },
  });
  const physics = world.resource("physics");
  physics.settle();
  const hit = physics.raycast({ x: 1001, y: 5, z: -501 }, { x: 0, y: -2, z: 0 }, 10);
  assert(hit !== null);
  assertEquals(hit.entity, floor.id);
  assertAlmostEquals(hit.distance, 5, 1e-4, "meters along the normalized direction");
  assertAlmostEquals(hit.point.x, 1001, 1e-4);
  assertAlmostEquals(hit.point.y, 0, 1e-4);
  assertAlmostEquals(hit.point.z, -501, 1e-4);
  assertAlmostEquals(hit.normal.y, 1, 1e-4);
  assertEquals(physics.raycast({ x: 1001, y: 5, z: -501 }, DOWN, 4), null, "maxDistance");
  simulation.dispose();
});

Deno.test("layers, exclude and sensors filter hits; inline layer arrays hit the mask cache", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const floor = physicsTestFloor(world);
  const box = physicsTestBox(world, { x: 0, y: 0.5, z: 0 }, { rigidBody: { kind: "fixed" } });
  const sensor = world.spawn({
    transform: { position: { x: 0, y: 2, z: 0 } },
    collider: { shape: { kind: "box" }, sensor: true, layer: "trigger" },
  });
  const physics = world.resource("physics");
  physics.settle();
  const from = { x: 0, y: 5, z: 0 };
  assertEquals(physics.raycast(from, DOWN, 10)?.entity, box.id, "sensors skipped by default");
  assertEquals(physics.raycast(from, DOWN, 10, { includeSensors: true })?.entity, sensor.id);
  assertEquals(physics.raycast(from, DOWN, 10, { layers: ["world"] })?.entity, floor.id);
  assertEquals(physics.raycast(from, DOWN, 10, { exclude: box.id })?.entity, floor.id);
  const table = (physics as PhysicsWorldState).layerTable;
  physics.raycast(from, DOWN, 10, { layers: ["world", "prop"] });
  const cached = table.cacheSize;
  for (let i = 0; i < 10; i++) physics.raycast(from, DOWN, 10, { layers: ["world", "prop"] });
  assertEquals(table.cacheSize, cached, "same content, no new cache entry");
  const out: EntityId[] = [];
  const count = physics.overlap({ kind: "sphere", radius: 3 }, { x: 0, y: 1, z: 0 }, out);
  assertEquals(count, 2);
  assertEquals(out, [floor.id, box.id].sort((a, b) => a - b), "ascending, sensors skipped");
  physics.overlap({ kind: "sphere", radius: 3 }, { x: 0, y: 1, z: 0 }, out, {
    includeSensors: true,
  });
  assertEquals(out.length, 3);
  simulation.dispose();
});

Deno.test("a collider spawned this Tick is hit only after the next physics.step (P4)", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const physics = world.resource("physics");
  physics.settle();
  const late = physicsTestFloor(world);
  assertEquals(physics.raycast({ x: 0, y: 5, z: 0 }, DOWN, 10), null);
  simulation.step(1);
  assertEquals(physics.raycast({ x: 0, y: 5, z: 0 }, DOWN, 10)?.entity, late.id);
  simulation.dispose();
});

Deno.test("box query sizes are full sizes", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const near = world.spawn({
    transform: { position: { x: 0.49, y: 0, z: 0 } },
    collider: { shape: { kind: "sphere", radius: 0.005 } },
  });
  const far = world.spawn({
    transform: { position: { x: 0.52, y: 5, z: 0 } },
    collider: { shape: { kind: "sphere", radius: 0.005 } },
  });
  const farFromNear = world.spawn({
    transform: { position: { x: 0.49, y: 5, z: 0 } },
    collider: { shape: { kind: "sphere", radius: 0.005 } },
  });
  const physics = world.resource("physics");
  physics.settle();
  const out: EntityId[] = [];
  physics.overlap({ kind: "box", size: { x: 1, y: 1, z: 1 } }, { x: 0, y: 0, z: 0 }, out);
  assertEquals(out, [near.id]);
  physics.overlap({ kind: "box", size: { x: 1, y: 1, z: 1 } }, { x: 0, y: 5, z: 0 }, out);
  assertEquals(out, [farFromNear.id], "0.49 inside the half size 0.5, 0.52 outside");
  assertEquals(out.includes(far.id), false);
  simulation.dispose();
});

Deno.test("shapeCast sweeps the shape; a shape starting inside hits at distance 0", async () => {
  const simulation = await physicsTestRapierSimulation();
  const world = simulation.world;
  const floor = physicsTestFloor(world);
  const physics = world.resource("physics");
  physics.settle();
  const hit = physics.shapeCast({ kind: "sphere", radius: 0.5 }, { x: 0, y: 3, z: 0 }, DOWN, 10);
  assert(hit !== null);
  assertEquals(hit.entity, floor.id);
  assertAlmostEquals(hit.distance, 2.5, 1e-3);
  assertAlmostEquals(hit.point.y, 0, 1e-3);
  assertAlmostEquals(hit.normal.y, 1, 1e-3);
  const capsule = physics.shapeCast(
    { kind: "capsule", height: 2, radius: 0.3 },
    { x: 0, y: 3, z: 0 },
    DOWN,
    10,
  );
  assertAlmostEquals(capsule!.distance, 2, 1e-3, "total height, caps included");
  const inside = physics.shapeCast(
    { kind: "box", size: { x: 1, y: 1, z: 1 } },
    { x: 0, y: 0, z: 0 },
    DOWN,
    1,
  );
  assertEquals(inside?.distance, 0);
  simulation.dispose();
});

Deno.test("invalid query arguments throw TAE6301 naming every problem", async () => {
  const simulation = await physicsTestRapierSimulation();
  const physics = simulation.world.resource("physics");
  const ray = assertThrows(() =>
    physics.raycast({ x: Number.NaN, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, -1)
  ) as ToyArtError;
  assert(isToyArtError(ray, "TAE6301"));
  assertEquals(ray.problems.map((p) => p.path).sort(), ["direction", "maxDistance", "origin.x"]);
  const shape = assertThrows(() =>
    physics.shapeCast({ kind: "box", size: { x: 1, y: 0, z: -1 } }, { x: 0, y: 0, z: 0 }, DOWN, 1)
  ) as ToyArtError;
  assertEquals(shape.problems.map((p) => p.path), ["shape.size.y", "shape.size.z"]);
  const overlap = assertThrows(() =>
    physics.overlap({ kind: "sphere", radius: 0 }, { x: 0, y: 0, z: 0 }, [])
  ) as ToyArtError;
  assert(isToyArtError(overlap, "TAE6301"));
  simulation.dispose();
});
