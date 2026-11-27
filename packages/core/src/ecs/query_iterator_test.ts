import { assertEquals, assertStrictEquals } from "@std/assert";
import { createTestWorld } from "./test_world.ts";

/** A World with `count` Entities whose `transform.position.x` is 0..count-1, and their Query. */
function numberedQuery(count: number) {
  const world = createTestWorld();
  for (let i = 0; i < count; i++) world.spawn({ transform: { position: { x: i } } });
  return world.query({ with: ["transform"] });
}

Deno.test("for...of, spread and Array.from see every member once, in the dense order", () => {
  const query = numberedQuery(4);
  const dense = query.entities.map((entity) => entity.transform.position.x);
  const viaForOf: number[] = [];
  for (const entity of query) viaForOf.push(entity.transform.position.x);
  assertEquals(viaForOf, dense);
  assertEquals([...query].map((entity) => entity.transform.position.x), dense);
  assertEquals(Array.from(query, (entity) => entity.transform.position.x), dense);
});

Deno.test("nested loops over the same Query see the full cross product", () => {
  const query = numberedQuery(3);
  const pairs: string[] = [];
  for (const a of query) {
    for (const b of query) pairs.push(`${a.transform.position.x}${b.transform.position.x}`);
  }
  assertEquals(pairs, ["00", "01", "02", "10", "11", "12", "20", "21", "22"]);
});

Deno.test("a loop left with break starts from the first member next time", () => {
  const query = numberedQuery(5);
  for (const entity of query) {
    if (entity.transform.position.x === 1) break;
  }
  const again: number[] = [];
  for (const entity of query) again.push(entity.transform.position.x);
  assertEquals(again.length, 5);
});

Deno.test("a loop left by a throw hands its iterator back too", () => {
  const query = numberedQuery(3);
  // Put exactly one iterator in the free list, so the throwing loop must take that one.
  const probe = query[Symbol.iterator]();
  probe.return?.();
  try {
    for (const _ of query) throw new Error("stop");
  } catch {
    // expected
  }
  assertStrictEquals(query[Symbol.iterator](), probe, "the throwing loop gave the iterator back");
});

Deno.test("sequential loops reuse one iterator and one result object", () => {
  const query = numberedQuery(2);
  const iterator = query[Symbol.iterator]();
  const firstResult = iterator.next();
  while (!iterator.next().done) { /* drain */ }
  const reused = query[Symbol.iterator]();
  assertStrictEquals(reused, iterator);
  assertStrictEquals(reused.next(), firstResult);
});

Deno.test("an iterator stays done once it reported done, even if members are added later", () => {
  const world = createTestWorld();
  world.spawn({ transform: {} });
  const query = world.query({ with: ["transform"] });
  const iterator = query[Symbol.iterator]();
  assertEquals(iterator.next().done, false);
  assertEquals(iterator.next().done, true);
  world.spawn({ transform: {} });
  assertEquals(iterator.next(), { value: undefined, done: true });
});

Deno.test("an empty Query iterates nothing", () => {
  const query = numberedQuery(0);
  let count = 0;
  for (const _ of query) count++;
  assertEquals(count, 0);
});

Deno.test("iterator helpers work on the Query's iterator, as on an array's", () => {
  const query = numberedQuery(4);
  const doubled = query[Symbol.iterator]().map((entity) => entity.transform.position.x * 2);
  assertEquals(doubled.toArray(), [0, 2, 4, 6]);
  assertEquals(Iterator.from(query).filter((e) => e.transform.position.x > 1).toArray().length, 2);
});

Deno.test("nested loops leave every iterator in the free list (none is handed out twice)", () => {
  const query = numberedQuery(2);
  for (const _a of query) {
    for (const _b of query) {
      for (const _c of query) { /* three levels deep */ }
    }
  }
  const handedOut = [query[Symbol.iterator](), query[Symbol.iterator](), query[Symbol.iterator]()];
  assertEquals(new Set(handedOut).size, 3, "three distinct iterators");
  const fresh = query[Symbol.iterator]();
  assertEquals(handedOut.includes(fresh), false, "a fourth one is new, not a reused active one");
});
