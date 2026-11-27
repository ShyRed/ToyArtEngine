/** CORE-13: `core.hierarchy` composes child transforms from parent transforms (§3.10). */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "../errors/toyart_error.ts";
import { createSimulation } from "../loop/simulation.ts";
import { quat } from "../math/quat.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import type { EntityId } from "./entity.ts";
import { hierarchySystem } from "./hierarchy_system.ts";
import type { Quat, Vec3 } from "./schema.ts";
import { createTestWorld } from "./test_world.ts";
import type { World } from "./world.ts";

const YAW_90 = quat.fromYaw(quat.identity(), Math.PI / 2);

function assertVec(actual: Readonly<Vec3>, expected: Readonly<Vec3>): void {
  assertAlmostEquals(actual.x, expected.x, 1e-9, `x of ${JSON.stringify(actual)}`);
  assertAlmostEquals(actual.y, expected.y, 1e-9, `y of ${JSON.stringify(actual)}`);
  assertAlmostEquals(actual.z, expected.z, 1e-9, `z of ${JSON.stringify(actual)}`);
}

function assertQuat(actual: Readonly<Quat>, expected: Readonly<Quat>): void {
  for (const key of ["x", "y", "z", "w"] as const) {
    assertAlmostEquals(actual[key], expected[key], 1e-9, `${key} of ${JSON.stringify(actual)}`);
  }
}

/** Run core.hierarchy once on a test World (outside the loop). */
function runHierarchy(world: World): void {
  const ctx = { queries: { children: world.query({ with: ["parent", "transform"] }) } };
  hierarchySystem.run(world, ctx as never);
}

Deno.test("a child's transform = parent position + parent rotation * (parent scale * local position)", () => {
  const simulation = createSimulation();
  const world = simulation.world;
  const parent = world.spawn({
    transform: { position: { x: 10, y: 1, z: 0 }, rotation: YAW_90, scale: { x: 2, y: 2, z: 2 } },
  });
  const child = world.spawn({
    transform: {},
    parent: {
      entity: parent.id,
      position: { x: 0, y: 0.5, z: -1 },
      rotation: YAW_90,
      scale: { x: 0.5, y: 1, z: 1 },
    },
  });
  simulation.step(1);
  // Yaw 90 turns -Z (forward) toward -X: (0, 1, -2) rotated is (-2, 1, 0).
  assertVec(child.transform.position, { x: 8, y: 2, z: 0 });
  assertQuat(child.transform.rotation, quat.fromYaw(quat.identity(), Math.PI));
  assertVec(child.transform.scale, { x: 1, y: 2, z: 2 });
  simulation.dispose();
});

Deno.test("parents are computed before children, whatever the spawn order", () => {
  const world = createTestWorld();
  // Spawn the grandchild first so id order and depth order disagree.
  const grandchild = world.spawn({ transform: {}, parent: { position: { x: 1 } } });
  const child = world.spawn({ transform: {}, parent: { position: { x: 1 } } });
  const root = world.spawn({ transform: { position: { x: 1 } } });
  world.add(grandchild, "parent", { entity: child.id, position: { x: 1 } });
  world.add(child, "parent", { entity: root.id, position: { x: 1 } });
  runHierarchy(world);
  assertVec(child.transform.position, { x: 2, y: 0, z: 0 });
  assertVec(grandchild.transform.position, { x: 3, y: 0, z: 0 });
});

Deno.test("changing parent.entity is detected and the depth order rebuilt", () => {
  const world = createTestWorld();
  const a = world.spawn({ transform: { position: { x: 10 } } });
  const b = world.spawn({ transform: {}, parent: { entity: a.id, position: { y: 1 } } });
  const c = world.spawn({ transform: {}, parent: { entity: a.id, position: { z: 1 } } });
  runHierarchy(world);
  assertVec(b.transform.position, { x: 10, y: 1, z: 0 });
  // Re-parent b under c (c now has to run first) by writing the field only.
  b.parent.entity = c.id;
  runHierarchy(world);
  assertVec(c.transform.position, { x: 10, y: 0, z: 1 });
  assertVec(b.transform.position, { x: 10, y: 1, z: 1 });
  // Moving the root moves the whole chain next Tick.
  a.transform.position.x = 0;
  runHierarchy(world);
  assertVec(b.transform.position, { x: 0, y: 1, z: 1 });
});

Deno.test("membership changes (parent added or removed) rebuild the order", () => {
  const world = createTestWorld();
  const root = world.spawn({ transform: { position: { x: 5 } } });
  const child = world.spawn({ transform: {} });
  runHierarchy(world);
  assertVec(child.transform.position, { x: 0, y: 0, z: 0 });
  world.add(child, "parent", { entity: root.id });
  runHierarchy(world);
  assertVec(child.transform.position, { x: 5, y: 0, z: 0 });
  world.remove(child, "parent");
  child.transform.position.x = -1;
  runHierarchy(world);
  assertEquals(child.transform.position.x, -1);
});

Deno.test("a null, dead or transform-less parent leaves the child's transform untouched", () => {
  const world = createTestWorld();
  const orphan = world.spawn({ transform: { position: { x: 3 } }, parent: {} });
  const doomed = world.spawn({ transform: { position: { x: 9 } } });
  const bare = world.spawn({ name: { value: "no transform" } });
  const ofBare = world.spawn({ transform: { position: { x: 4 } }, parent: { entity: bare.id } });
  const ofDead = world.spawn({
    transform: { position: { x: 7 } },
    parent: { entity: 999 as EntityId },
  });
  runHierarchy(world);
  assertEquals(orphan.transform.position.x, 3);
  assertEquals(ofBare.transform.position.x, 4);
  assertEquals(ofDead.transform.position.x, 7);
  assert(world.isAlive(doomed));
});

Deno.test("a parent loop throws TAE1006 naming the Entities", () => {
  const world = createTestWorld();
  const a = world.spawn({ transform: {}, parent: {} });
  const b = world.spawn({ transform: {}, parent: { entity: a.id } });
  a.parent.entity = b.id;
  const error = assertThrows(() => runHierarchy(world));
  assert(isToyArtError(error, "TAE1006"), String(error));
  assertEquals(error.details, { entities: [1, 2, 1] });
  const self = createTestWorld();
  const loner = self.spawn({ transform: {}, parent: {} });
  loner.parent.entity = loner.id;
  const selfError = assertThrows(() => runHierarchy(self));
  assert(isToyArtError(selfError, "TAE1006"));
  assertEquals(selfError.details, { entities: [1, 1] });
});

Deno.test("a Tick System writing a child's transform is overwritten in postTick", () => {
  const plugin = definePlugin({
    name: "pusher",
    systems: {
      push: defineSystem({
        queries: { children: { with: ["parent", "transform"] } },
        run(_world, ctx) {
          for (const child of ctx.queries.children) child.transform.position.x += 100;
        },
      }),
    },
  });
  const simulation = createSimulation({ plugins: [plugin] });
  const root = simulation.world.spawn({ transform: { position: { x: 1 } } });
  const child = simulation.world.spawn({ transform: {}, parent: { entity: root.id } });
  simulation.step(3);
  assertEquals(child.transform.position.x, 1);
  simulation.dispose();
});

Deno.test("each World has its own cached order", () => {
  const first = createTestWorld();
  const second = createTestWorld();
  const rootA = first.spawn({ transform: { position: { x: 1 } } });
  const childA = first.spawn({ transform: {}, parent: { entity: rootA.id } });
  const rootB = second.spawn({ transform: { position: { x: 2 } } });
  const childB = second.spawn({ transform: {}, parent: { entity: rootB.id } });
  runHierarchy(first);
  runHierarchy(second);
  assertEquals([childA.transform.position.x, childB.transform.position.x], [1, 2]);
});
