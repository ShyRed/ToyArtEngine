import { assert, assertEquals, assertThrows } from "@std/assert";
import vectors from "./random_vectors.v1.json" with { type: "json" };
import { isToyArtError } from "../errors/toyart_error.ts";
import { SeededRandom } from "./seeded_random.ts";

type State = [number, number, number, number];

function draw<T>(count: number, next: () => T): T[] {
  return Array.from({ length: count }, next);
}

function assertTae1303(fn: () => unknown): void {
  const error = assertThrows(fn);
  assert(isToyArtError(error, "TAE1303"), String(error));
}

Deno.test("xoshiro128** reproduces the published outputs for state {1, 2, 3, 4}", () => {
  const { state, nextUint32 } = vectors.xoshiroState1234;
  const random = SeededRandom.fromState(state as State);
  assertEquals(random.seed, 0);
  assertEquals(draw(nextUint32.length, () => random.nextUint32()), nextUint32);
});

Deno.test("seeding gives the shared state and sequence for every Seed", () => {
  for (const { seed, state, nextUint32 } of vectors.seeds) {
    const random = new SeededRandom(seed);
    assertEquals(random.seed, seed);
    assertEquals(random.getState(), state.map(Number), `state for seed ${seed}`);
    assertEquals(draw(nextUint32.length, () => random.nextUint32()), nextUint32, `seed ${seed}`);
  }
});

Deno.test("float and range match the shared vectors", () => {
  const floats = new SeededRandom(vectors.float.seed);
  assertEquals(draw(vectors.float.values.length, () => floats.float()), vectors.float.values);

  const { seed, min, max, values } = vectors.range;
  const ranges = new SeededRandom(seed);
  assertEquals(draw(values.length, () => ranges.range(min, max)), values);
});

Deno.test("int matches the shared vectors, including the full int32 range", () => {
  for (const { seed, min, max, values } of vectors.int) {
    const random = new SeededRandom(seed);
    assertEquals(draw(values.length, () => random.int(min, max)), values, `int(${min}, ${max})`);
  }
});

Deno.test("chance, weightedIndex, shuffle and pick match the shared vectors", () => {
  const chance = new SeededRandom(vectors.chance.seed);
  const { p } = vectors.chance;
  assertEquals(draw(vectors.chance.values.length, () => chance.chance(p)), vectors.chance.values);

  const weighted = new SeededRandom(vectors.weightedIndex.seed);
  const { weights } = vectors.weightedIndex;
  assertEquals(
    draw(vectors.weightedIndex.values.length, () => weighted.weightedIndex(weights)),
    vectors.weightedIndex.values,
  );

  const items = [...vectors.shuffle.input];
  const shuffled = new SeededRandom(vectors.shuffle.seed).shuffle(items);
  assert(shuffled === items, "shuffle works in place and returns its argument");
  assertEquals(shuffled, vectors.shuffle.output);

  const picker = new SeededRandom(vectors.pick.seed);
  assertEquals(
    draw(vectors.pick.values.length, () => picker.pick(vectors.pick.items)),
    vectors.pick.values,
  );
});

Deno.test("derive uses the parent's Seed, not its position", () => {
  const { seed, advanceParentBy, parts, derivedSeed, nextUint32 } = vectors.derive;
  const parent = new SeededRandom(seed);
  for (let i = 0; i < advanceParentBy; i++) parent.nextUint32();
  const child = parent.derive(...parts);
  assertEquals(child.seed, derivedSeed);
  assertEquals(draw(nextUint32.length, () => child.nextUint32()), nextUint32);
  assertEquals(new SeededRandom(seed).derive(...parts).seed, derivedSeed);
});

Deno.test("getState and setState save and resume a sequence exactly", () => {
  const random = new SeededRandom(42);
  random.nextUint32();
  const saved = random.getState();
  const expected = draw(5, () => random.nextUint32());

  random.setState(saved);
  assertEquals(draw(5, () => random.nextUint32()), expected);
  assertEquals(random.seed, 42, "setState keeps the Seed");
  const resumed = SeededRandom.fromState(saved);
  assertEquals(draw(5, () => resumed.nextUint32()), expected);

  const current = random.getState();
  current[0] = 123;
  assert(random.getState()[0] !== 123, "getState returns a copy");
});

Deno.test("an all-zero state is rejected with TAE1303", () => {
  assertTae1303(() => SeededRandom.fromState([0, 0, 0, 0]));
  assertTae1303(() => new SeededRandom(1).setState([0, 0, 0, 2 ** 32]));
});

Deno.test("the Seed is normalized to uint32", () => {
  assertEquals(new SeededRandom(-1).seed, 4294967295);
  assertEquals(new SeededRandom(-1).getState(), new SeededRandom(4294967295).getState());
});

Deno.test("int stays inside its bounds and covers them", () => {
  const random = new SeededRandom(7);
  const seen = new Set<number>();
  for (let i = 0; i < 2000; i++) {
    const value = random.int(-3, 3);
    assert(value >= -3 && value <= 3 && Number.isInteger(value));
    seen.add(value);
  }
  assertEquals(seen.size, 7);
  assertEquals(random.int(5, 5), 5);
});

Deno.test("float and range stay in [0, 1) and [min, max)", () => {
  const random = new SeededRandom(3);
  for (let i = 0; i < 2000; i++) {
    const f = random.float();
    assert(f >= 0 && f < 1);
    const r = random.range(-2, 2);
    assert(r >= -2 && r < 2);
  }
});

Deno.test("TAE1303 for bad int bounds, an empty pick and bad weights", () => {
  const random = new SeededRandom(1);
  assertTae1303(() => random.int(2, 1));
  assertTae1303(() => random.int(0.5, 3));
  assertTae1303(() => random.int(0, 2 ** 31));
  assertTae1303(() => random.int(-(2 ** 31) - 1, 0));
  assertTae1303(() => random.int(NaN, 3));
  assertTae1303(() => random.pick([]));
  assertTae1303(() => random.weightedIndex([]));
  assertTae1303(() => random.weightedIndex([0, 0]));
  assertTae1303(() => random.weightedIndex([1, -1]));
  assertTae1303(() => random.weightedIndex([1, NaN]));
  assertTae1303(() => random.weightedIndex([1, Infinity]));
  assertTae1303(() => random.weightedIndex([Number.MAX_VALUE, Number.MAX_VALUE]));
});

Deno.test("weightedIndex never returns a zero-weight index", () => {
  const random = new SeededRandom(11);
  for (let i = 0; i < 2000; i++) {
    const index = random.weightedIndex([0, 2, 0, 1, 0]);
    assert(index === 1 || index === 3, String(index));
  }
});

Deno.test("shuffle keeps every element", () => {
  const items = Array.from({ length: 50 }, (_, i) => i);
  new SeededRandom(5).shuffle(items);
  assertEquals([...items].sort((a, b) => a - b), Array.from({ length: 50 }, (_, i) => i));
  assertEquals(new SeededRandom(5).shuffle([]), []);
  assertEquals(new SeededRandom(5).shuffle(["only"]), ["only"]);
});
