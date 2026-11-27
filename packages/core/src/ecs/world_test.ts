import { assert, assertEquals, assertFalse, assertStrictEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "../errors/toyart_error.ts";
import type { Entity, EntityId } from "./entity.ts";
import { defineResource } from "./resource.ts";
import { createTestWorld, inPhase } from "./test_world.ts";

function expectCode(code: `TAE${number}`, body: () => unknown): ToyArtError {
  const error = assertThrows(body);
  assert(isToyArtError(error, code), `expected ${code}, got: ${error}`);
  return error;
}

Deno.test("spawn: ids start at 1 in spawn order; defaults fill missing fields", () => {
  const world = createTestWorld();
  const a = world.spawn({ transform: { position: { y: -0.3 } } });
  const b = world.spawn({ ecsTestMover: {} });
  assertEquals(a.id, 1);
  assertEquals(b.id, 2);
  assertEquals(a.transform, {
    position: { x: 0, y: -0.3, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    scale: { x: 1, y: 1, z: 1 },
  });
  assertEquals(b.ecsTestMover, { speed: 3, direction: { x: 0, y: 0 }, mode: "walk" });
  assertEquals(world.size, 2);
  assertStrictEquals(world.get(a.id), a);
  assert(world.isAlive(a));
});

Deno.test("spawn copies its data deeply and the Entity prints the whole truth", () => {
  const world = createTestWorld();
  const position = { x: 1, y: 2, z: 3 };
  const entity = world.spawn({ transform: { position }, hidden: {} });
  position.x = 99;
  assertEquals(entity.transform.position.x, 1);
  assertEquals(Object.keys(entity), ["id", "transform", "hidden"]);
  assertEquals(JSON.parse(JSON.stringify(entity)).hidden, {});
});

Deno.test("despawn: the Entity leaves the World; despawning twice is a no-op", () => {
  const world = createTestWorld();
  const a = world.spawn({ transform: {} });
  const b = world.spawn({ transform: {} });
  world.despawn(a);
  world.despawn(a);
  assertFalse(world.isAlive(a));
  assertEquals(world.get(a.id), undefined);
  assertEquals(world.size, 1);
  assertEquals(world.entities, [b]);
  assertFalse(world.has(a, "transform"));
});

Deno.test("despawn takes children with it: parent first, then children in ascending id order", () => {
  const world = createTestWorld();
  const order: number[] = [];
  world.query({ with: ["transform"] }).onEntityRemoved((e) => order.push(e.id));
  const root = world.spawn({ transform: {} }); // 1
  const childB = world.spawn({ transform: {}, parent: { entity: root.id } }); // 2
  const other = world.spawn({ transform: {} }); // 3
  const grandchild = world.spawn({ transform: {}, parent: { entity: childB.id } }); // 4
  const childA = world.spawn({ transform: {}, parent: { entity: root.id } }); // 5
  world.despawn(root);
  assertEquals(order, [root.id, childB.id, grandchild.id, childA.id]);
  assertEquals(world.entities, [other]);
});

Deno.test("add, replace and remove outside a phase", () => {
  const world = createTestWorld();
  const entity = world.spawn({ transform: {} });
  const movers = world.query({ with: ["ecsTestMover"] });
  let added = 0;
  movers.onEntityAdded(() => added++);
  world.add(entity, "ecsTestMover", { speed: 5 });
  assert(world.has(entity, "ecsTestMover"));
  assertEquals(entity.ecsTestMover?.speed, 5);
  assertEquals(added, 1);
  // Replacing keeps membership and runs no hooks.
  world.add(entity, "ecsTestMover", { speed: 7 });
  assertEquals(entity.ecsTestMover?.speed, 7);
  assertEquals(added, 1);
  assert(movers.has(entity));
  world.remove(entity, "ecsTestMover");
  assertFalse(world.has(entity, "ecsTestMover"));
  assertFalse("ecsTestMover" in entity);
  world.remove(entity, "ecsTestMover"); // removing a missing Component does nothing
  assertEquals(movers.size, 0);
});

Deno.test("ensure returns present data, or adds the Component with init merged over defaults", () => {
  const world = createTestWorld();
  const entity = world.spawn({ transform: {} });
  assertStrictEquals(world.ensure(entity, "transform"), entity.transform);
  const mover = world.ensure(entity, "ecsTestMover", { speed: 1 });
  assertEquals(mover.speed, 1);
  assertStrictEquals(entity.ecsTestMover, mover);
  assertStrictEquals(world.ensure(entity, "ecsTestMover", { speed: 9 }), mover);
  assertEquals(mover.speed, 1);
});

Deno.test("add/remove/ensure after the despawn was flushed throw TAE1002", () => {
  const world = createTestWorld();
  const entity = world.spawn({ transform: {} });
  world.despawn(entity);
  const error = expectCode("TAE1002", () => world.add(entity, "hidden"));
  assertEquals(error.details, { entity: entity.id, operation: "world.add()" });
  expectCode("TAE1002", () => world.remove(entity, "transform"));
  expectCode("TAE1002", () => world.ensure(entity, "hidden"));
  // An Entity object this World never spawned is not alive either.
  expectCode("TAE1002", () => world.add({ id: 77 as EntityId }, "hidden"));
});

Deno.test("unregistered Component -> TAE1001 with did-you-mean and the fix hint", () => {
  const world = createTestWorld();
  const error = expectCode("TAE1001", () => world.spawn({ transfrom: {} } as never));
  assertEquals(
    error.message,
    [
      'TAE1001 Unknown Component: "transfrom" in world.spawn().',
      'Why: No Component named "transfrom" is registered in this Game. Did you mean "transform"?',
      "Fix: Register its definition in a Plugin's `components` (definePlugin({ name, components: [Transfrom] })) and pass the Plugin to createGame({ plugins }), or fix the name.",
      "Docs: docs/errors.md#tae1001",
    ].join("\n"),
  );
  const entity = world.spawn({ transform: {} });
  for (
    const [site, call] of [
      ["world.add()", () => world.add(entity, "movr" as never)],
      ["world.ensure()", () => world.ensure(entity, "movr" as never)],
      ["world.remove()", () => world.remove(entity, "movr" as never)],
      ["world.has()", () => world.has(entity, "movr" as never)],
      ["world.query()", () => world.query({ with: ["movr" as never] })],
      ["world.query()", () => world.query({ with: ["transform"], without: ["movr" as never] })],
    ] as const
  ) {
    const failure = expectCode("TAE1001", call);
    assertEquals(failure.details.site, site);
  }
  // `id` can never be a Component.
  expectCode("TAE1001", () => world.spawn({ id: {} } as never));
});

Deno.test("invalid data -> one TAE1003 listing every problem; no id is used up", () => {
  const world = createTestWorld();
  const error = expectCode("TAE1003", () =>
    world.spawn({
      transform: { position: { x: Number.NaN } },
      name: { value: "x".repeat(65) },
      ecsTestMover: { speed: 11, sped: 1 } as never,
    }));
  assertEquals(error.problems.map((p) => p.path), [
    "transform.position.x",
    "name.value",
    "ecsTestMover.speed",
    "ecsTestMover.sped",
  ]);
  assert(
    error.message.includes('- ecsTestMover.sped: unknown field "sped" (did you mean "speed"?)'),
  );
  assertEquals(world.spawn({}).id, 1);
  const entity = world.spawn({ transform: {} });
  expectCode("TAE1003", () => world.add(entity, "ecsTestMover", { mode: "fly" as never }));
  expectCode("TAE1003", () => world.ensure(entity, "ecsTestMover", { speed: -1 }));
  expectCode("TAE1003", () => world.spawn(5 as never));
});

Deno.test("validate: false skips schema validation but still checks names", () => {
  const world = createTestWorld({ validate: false });
  const entity = world.spawn({ ecsTestMover: { speed: 99 } });
  assertEquals(entity.ecsTestMover.speed, 99);
  expectCode("TAE1001", () => world.spawn({ movr: {} } as never));
});

Deno.test("findByName returns the lowest id among live Entities with that name", () => {
  const world = createTestWorld();
  world.spawn({ name: { value: "crate" } });
  const second = world.spawn({ name: { value: "toy" } });
  const third = world.spawn({ name: { value: "toy" } });
  assertStrictEquals(world.findByName("toy"), second);
  world.despawn(second);
  assertStrictEquals(world.findByName("toy"), third);
  assertEquals(world.findByName("nothing"), undefined);
});

Deno.test("world.entities is dense and has no duplicates after despawns", () => {
  const world = createTestWorld();
  const spawned: Entity[] = [];
  for (let i = 0; i < 10; i++) spawned.push(world.spawn({ transform: {} }));
  for (const index of [0, 9, 4]) world.despawn(spawned[index]);
  assertEquals(world.size, 7);
  assertEquals(
    [...world.entities].map((e) => e.id).sort((a, b) => a - b),
    [2, 3, 4, 6, 7, 8, 9],
  );
  for (const entity of world.entities) assertStrictEquals(world.get(entity.id), entity);
});

Deno.test("world.flush outside a phase is allowed; inside a phase it throws TAE1110", () => {
  const world = createTestWorld();
  world.flush();
  inPhase(world, "tick", () => {
    const error = expectCode("TAE1110", () => world.flush());
    assertEquals(error.details, { method: "world.flush()", phase: "tick" });
  });
  assertEquals(world.phase, null);
});

Deno.test("phase and isDeferring report the running phase", () => {
  const world = createTestWorld();
  assertEquals([world.phase, world.isDeferring], [null, false]);
  world.beginPhase("postTick");
  assertEquals([world.phase, world.isDeferring], ["postTick", true]);
  expectCode("TAE1110", () => world.beginPhase("render"));
  world.endPhase();
  assertEquals([world.phase, world.isDeferring], [null, false]);
});

Deno.test("seed and registry are the ones the World was created with", () => {
  const world = createTestWorld();
  assertEquals(world.seed, 1);
  assertEquals(world.registry.component("transform")?.plugin, "core");
  const resourceWorld = createTestWorld({
    resources: [defineResource("ecsTestBoard", { doc: "x", create: () => ({ cells: 3 }) })],
  });
  assertEquals(resourceWorld.registry.resources().map((r) => r.name), ["ecsTestBoard"]);
});
