/**
 * Chunk Keys (WLD-08, WLD-12, M04 §8, exit criterion 7): every vector of the shared fixture
 * `schemas/fixtures/chunk-keys.json` (also read by C# `ChunkKeyTests.cs`): negative coordinates,
 * positions beyond 1e7 m, `-0`, the range limit, packed ids and the text form. A Level is one Chunk
 * by document, whatever its Entities' positions.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { type ErrorCode, isToyArtError, ToyArtError } from "@toyart/core";
import {
  CHUNK_KEY_LIMIT,
  CHUNK_SIZE_M,
  chunkCenter,
  chunkContains,
  chunkKeyFromId,
  chunkKeyId,
  chunkKeyOf,
  chunkKeysEqual,
  chunkKeyToString,
  chunkOrigin,
  levelChunkKey,
  parseChunkKey,
} from "./chunk_key.ts";

/** A fixture number: JSON numbers, or strings ("-0", "NaN", "Infinity", "-Infinity", "1e300"). */
type FixtureNumber = number | string;

/** A key as the fixture writes it. */
interface FixtureKey {
  readonly x: number;
  readonly z: number;
}

interface ChunkKeyFixture {
  readonly chunkSizeM: number;
  readonly limit: number;
  readonly positions: readonly { x: FixtureNumber; z: FixtureNumber; key: FixtureKey }[];
  readonly outOfRange: readonly FixtureNumber[];
  readonly ids: readonly { key: FixtureKey; id: number }[];
  readonly invalidIds: readonly number[];
  readonly strings: readonly { text: string; key: FixtureKey; canonical: string }[];
  readonly invalidStrings: readonly string[];
  readonly outOfRangeStrings: readonly string[];
}

const fixture: ChunkKeyFixture = JSON.parse(
  await Deno.readTextFile(new URL("../../../../schemas/fixtures/chunk-keys.json", import.meta.url)),
);

/** The number a fixture value stands for. */
function numberOf(value: FixtureNumber): number {
  return typeof value === "number" ? value : value === "-0" ? -0 : Number(value);
}

/** Asserts that `fn` throws a ToyArtError with `code`. */
function assertCode(fn: () => unknown, code: ErrorCode): void {
  const error = assertThrows(fn, ToyArtError);
  const actual = error.code;
  assert(isToyArtError(error, code), `expected ${code}, got ${actual}`);
}

Deno.test("the constants match the fixture", () => {
  assertEquals(CHUNK_SIZE_M, fixture.chunkSizeM);
  assertEquals(CHUNK_KEY_LIMIT, fixture.limit);
  assertEquals(CHUNK_KEY_LIMIT, 2 ** 25);
});

Deno.test("chunkKeyOf maps every fixture position (negative, -0, beyond 1e7 m) to its key", () => {
  for (const vector of fixture.positions) {
    const position = { x: numberOf(vector.x), z: numberOf(vector.z) };
    const key = chunkKeyOf(position);
    assertEquals(key, vector.key, `position ${vector.x}, ${vector.z}`);
    assert(!Object.is(key.x, -0) && !Object.is(key.z, -0), "-0 becomes 0");
    assert(chunkContains(vector.key, position));
    const out = { x: 7, z: 7 };
    assert(chunkKeyOf(position, out) === out);
    assertEquals(out, vector.key);
  }
});

Deno.test("out-of-range and non-finite coordinates throw TAE7501 on either axis", () => {
  for (const value of fixture.outOfRange) {
    assertCode(() => chunkKeyOf({ x: numberOf(value), z: 0 }), "TAE7501");
    assertCode(() => chunkKeyOf({ x: 0, z: numberOf(value) }), "TAE7501");
  }
});

Deno.test("chunkKeyId packs keys into the fixture's safe integers and back", () => {
  for (const { key, id } of fixture.ids) {
    assertEquals(chunkKeyId(key), id);
    assert(Number.isSafeInteger(id));
    assertEquals(chunkKeyFromId(id), key);
    const out = { x: 0, z: 0 };
    assert(chunkKeyFromId(id, out) === out);
    assertEquals(out, key);
  }
  for (const id of fixture.invalidIds) assertCode(() => chunkKeyFromId(id), "TAE7501");
  assertCode(() => chunkKeyId({ x: CHUNK_KEY_LIMIT, z: 0 }), "TAE7501");
  assertCode(() => chunkKeyId({ x: 0.5, z: 0 }), "TAE7501");
});

Deno.test("ids sort like (x, z) pairs", () => {
  const keys = fixture.ids.map((vector) => vector.key);
  const byId = [...keys].sort((a, b) => chunkKeyId(a) - chunkKeyId(b));
  const byPair = [...keys].sort((a, b) => a.x - b.x || a.z - b.z);
  assertEquals(byId, byPair);
});

Deno.test("text form: fixture strings parse and print canonically; invalid text is TAE7502", () => {
  for (const { text, key, canonical } of fixture.strings) {
    assertEquals(parseChunkKey(text), key);
    assertEquals(chunkKeyToString(parseChunkKey(text)), canonical);
  }
  for (const text of fixture.invalidStrings) assertCode(() => parseChunkKey(text), "TAE7502");
  for (const text of fixture.outOfRangeStrings) assertCode(() => parseChunkKey(text), "TAE7501");
});

Deno.test("chunkOrigin, chunkCenter, chunkContains and chunkKeysEqual", () => {
  assertEquals(chunkOrigin({ x: -2, z: 3 }), { x: -128, z: 192 });
  assertEquals(chunkCenter({ x: -2, z: 3 }), { x: -96, z: 224 });
  const out = { x: 0, z: 0 };
  assert(chunkCenter({ x: 0, z: 0 }, out) === out);
  assert(chunkKeysEqual({ x: 1, z: -1 }, { x: 1, z: -1 }));
  assert(!chunkKeysEqual({ x: 1, z: -1 }, { x: -1, z: 1 }));
  assert(!chunkContains({ x: 0, z: 0 }, { x: Number.NaN, z: 0 }));
  assert(chunkContains({ x: 0, z: 0 }, { x: -0, z: 63.9 }));
});

Deno.test("a Level is one Chunk by document: levelChunkKey ignores Entity positions (WLD-12)", () => {
  assertEquals(levelChunkKey({}), { x: 0, z: 0 });
  assertEquals(levelChunkKey({ chunk: { x: -3, z: 12 } }), { x: -3, z: 12 });
  // Shelf 1 is about 50 m long, so an Entity at x = 70 m lies in another grid Chunk; it still
  // belongs to the Level's Chunk, because membership comes from the document, not from positions.
  const farEntity = { x: 70, z: -10 };
  assertEquals(chunkKeyOf(farEntity), { x: 1, z: -1 });
  assertEquals(levelChunkKey({ chunk: { x: 0, z: 0 } }), { x: 0, z: 0 });
});
