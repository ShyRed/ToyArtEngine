import { assert, assertEquals, assertFalse, assertStrictEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "../errors/toyart_error.ts";
import { createTestWorld, inPhase } from "./test_world.ts";

Deno.test("the same spec in any name order returns the same cached Query", () => {
  const world = createTestWorld();
  const a = world.query({ with: ["transform", "ecsTestMover"], without: ["hidden"] });
  const b = world.query({ with: ["ecsTestMover", "transform", "transform"], without: ["hidden"] });
  assertStrictEquals(a, b);
  assertEquals(a.key, "ecsTestMover,transform!hidden");
  assertEquals(world.query({ with: ["transform"] }).key, "transform");
  assertEquals(
    world.query({ with: ["transform"], without: ["hidden", "ecsTestFrozen"] }).key,
    "transform!ecsTestFrozen,hidden",
  );
});

Deno.test("membership follows with/without, including Entities that existed before the query", () => {
  const world = createTestWorld();
  const visible = world.spawn({ transform: {} });
  const hidden = world.spawn({ transform: {}, hidden: {} });
  const query = world.query({ with: ["transform"], without: ["hidden"] });
  assertEquals(query.entities, [visible]);
  assert(query.has(visible));
  assertFalse(query.has(hidden));
  world.remove(hidden, "hidden");
  world.add(visible, "hidden");
  assertEquals(query.entities, [hidden]);
  assertEquals(query.size, 1);
});

Deno.test("iteration: for...of and index loops see the same dense members", () => {
  const world = createTestWorld();
  for (let i = 0; i < 5; i++) world.spawn({ transform: { position: { x: i } } });
  const query = world.query({ with: ["transform"] });
  const viaForOf: number[] = [];
  for (const entity of query) viaForOf.push(entity.transform.position.x);
  const viaIndex: number[] = [];
  for (let i = 0; i < query.entities.length; i++) {
    viaIndex.push(query.entities[i].transform.position.x);
  }
  assertEquals(viaForOf, [0, 1, 2, 3, 4]);
  assertEquals(viaIndex, viaForOf);
});

Deno.test("members leave by swap-remove (order changes, nothing is skipped or duplicated)", () => {
  const world = createTestWorld();
  const entities = [1, 2, 3, 4].map(() => world.spawn({ transform: {} }));
  const query = world.query({ with: ["transform"] });
  world.despawn(entities[0]);
  assertEquals(query.entities.map((e) => e.id), [4, 2, 3]);
  world.despawn(entities[3]);
  assertEquals(query.entities.map((e) => e.id), [3, 2]);
});

Deno.test("single(): undefined when empty, the member when one, TAE1008 when several", () => {
  const world = createTestWorld();
  const query = world.query({ with: ["ecsTestMover"] });
  assertEquals(query.single(), undefined);
  const player = world.spawn({ ecsTestMover: {} });
  assertStrictEquals(query.single(), player);
  world.spawn({ ecsTestMover: {} });
  const error = assertThrows(() => query.single());
  assert(isToyArtError(error, "TAE1008"));
  assertEquals(error.details, { query: "ecsTestMover", size: 2 });
});

Deno.test("hooks outside a phase run at once, inside spawn/add/remove/despawn", () => {
  const world = createTestWorld();
  const query = world.query({ with: ["ecsTestMover"] });
  const log: string[] = [];
  query.onEntityAdded((e) => log.push(`added ${e.id}`));
  query.onEntityRemoved((e) => log.push(`removed ${e.id} speed ${e.ecsTestMover.speed}`));
  const entity = world.spawn({ ecsTestMover: { speed: 2 } });
  assertEquals(log, ["added 1"]);
  world.remove(entity, "ecsTestMover");
  assertEquals(log, ["added 1", "removed 1 speed 2"]);
  world.add(entity, "ecsTestMover", { speed: 4 });
  world.despawn(entity);
  assertEquals(log, ["added 1", "removed 1 speed 2", "added 1", "removed 1 speed 4"]);
});

Deno.test("hooks inside a phase run at the phase-end flush", () => {
  const world = createTestWorld();
  const query = world.query({ with: ["ecsTestMover"] });
  const log: string[] = [];
  query.onEntityAdded((e) => log.push(`added ${e.id}`));
  query.onEntityRemoved((e) => log.push(`removed ${e.id}`));
  const existing = world.spawn({ ecsTestMover: {} });
  log.length = 0;
  inPhase(world, "tick", () => {
    world.spawn({ ecsTestMover: {} });
    world.despawn(existing);
    assertEquals(log, []);
  });
  assertEquals(log, ["added 2", "removed 1"]);
});

Deno.test('onEntityAdded replays existing members by default; existing: "skip" does not', () => {
  const world = createTestWorld();
  world.spawn({ transform: {} });
  world.spawn({ transform: {} });
  const query = world.query({ with: ["transform"] });
  const replayed: number[] = [];
  query.onEntityAdded((e) => replayed.push(e.id));
  assertEquals(replayed, [1, 2]);
  const skipped: number[] = [];
  query.onEntityAdded((e) => skipped.push(e.id), { existing: "skip" });
  assertEquals(skipped, []);
  world.spawn({ transform: {} });
  assertEquals(skipped, [3]);
});

Deno.test("the removed hook still sees the Component data that is leaving", () => {
  const world = createTestWorld();
  const query = world.query({ with: ["name"] });
  const seen: string[] = [];
  query.onEntityRemoved((e) => seen.push(e.name.value));
  const entity = world.spawn({ name: { value: "crate" } });
  inPhase(world, "tick", () => world.remove(entity, "name"));
  assertEquals(seen, ["crate"]);
  assertFalse(world.has(entity, "name"));
});

Deno.test("an Entity leaving through a `without` Component triggers the removed hook", () => {
  const world = createTestWorld();
  const query = world.query({ with: ["transform"], without: ["hidden"] });
  const log: string[] = [];
  query.onEntityAdded((e) => log.push(`+${e.id}`));
  query.onEntityRemoved((e) => log.push(`-${e.id} hidden=${world.has(e, "hidden")}`));
  const entity = world.spawn({ transform: {} });
  world.add(entity, "hidden");
  world.remove(entity, "hidden");
  assertEquals(log, ["+1", "-1 hidden=false", "+1"]);
});

Deno.test("hooks for one change run in query creation order; unsubscribe stops a hook", () => {
  const world = createTestWorld();
  const order: string[] = [];
  const second = world.query({ with: ["transform", "hidden"] });
  const first = world.query({ with: ["hidden"] });
  second.onEntityAdded(() => order.push("transform+hidden"));
  const stop = first.onEntityAdded(() => order.push("hidden"));
  world.spawn({ transform: {}, hidden: {} });
  assertEquals(order, ["transform+hidden", "hidden"]);
  stop();
  world.spawn({ transform: {}, hidden: {} });
  assertEquals(order, ["transform+hidden", "hidden", "transform+hidden"]);
});

Deno.test("a query with no `with` names matches every live Entity not excluded", () => {
  const world = createTestWorld();
  world.spawn({});
  world.spawn({ hidden: {} });
  assertEquals(world.query({ with: [] }).size, 2);
  assertEquals(world.query({ with: [], without: ["hidden"] }).size, 1);
});
