import { assert, assertEquals, assertThrows } from "@std/assert";
import vectors from "./random_vectors.v1.json" with { type: "json" };
import { type ErrorCode, isToyArtError } from "../errors/toyart_error.ts";
import { deriveSeed, encodeSeedParts, type SeedPart } from "./derive_seed.ts";
import { murmur3 } from "./murmur3.ts";

/** Builds the error vectors' parts: `{ utf16: [...] }` is a string given as UTF-16 code units. */
function errorParts(parts: readonly (number | { utf16: number[] })[]): SeedPart[] {
  return parts.map((part) => typeof part === "number" ? part : String.fromCharCode(...part.utf16));
}

/** Asserts that `fn` throws a ToyArtError with `code`. */
function assertThrowsCode(fn: () => unknown, code: ErrorCode, message?: string): void {
  const error = assertThrows(fn);
  assert(isToyArtError(error, code), message ?? String(error));
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.test("deriveSeed matches every shared vector", () => {
  for (const { seed, parts, result } of vectors.deriveSeed) {
    assertEquals(
      deriveSeed(seed, ...parts),
      result,
      `deriveSeed(${seed}, ${JSON.stringify(parts)})`,
    );
  }
});

Deno.test("deriveSeed nests hierarchically", () => {
  assertEquals(
    deriveSeed(deriveSeed(42, "chunk", 3, -7), "trees"),
    vectors.deriveSeedNested.result,
  );
});

Deno.test("the canonical part encoding matches the shared bytes", () => {
  assertEquals(toHex(encodeSeedParts(vectors.encodedParts.parts)), vectors.encodedParts.bytesHex);
});

Deno.test("the streamed hash equals murmur3 over the canonical encoding", () => {
  for (const { seed, parts } of vectors.deriveSeed) {
    assertEquals(deriveSeed(seed, ...parts), murmur3(encodeSeedParts(parts), seed));
  }
  // Strings of every padding length and every UTF-8 sequence length.
  for (const text of ["", "a", "ab", "abc", "abcd", "é", "€uro", "🧸🧸", "aé€🧸"]) {
    assertEquals(deriveSeed(9, text, 5), murmur3(encodeSeedParts([text, 5]), 9), text);
  }
});

Deno.test("deriveSeed tags and length-prefixes parts so they cannot collide", () => {
  assert(deriveSeed(4294967295, "ab", "c") !== deriveSeed(4294967295, "a", "bc"));
  assert(deriveSeed(42, 1) !== deriveSeed(42, "1"));
  assert(deriveSeed(42, 3, -7) !== deriveSeed(42, -7, 3));
});

Deno.test("deriveSeed normalizes the parent Seed to uint32", () => {
  assertEquals(deriveSeed(-1, "trees"), deriveSeed(4294967295, "trees"));
  assertEquals(deriveSeed(2 ** 32 + 42, "trees"), deriveSeed(42, "trees"));
});

Deno.test("deriveSeed throws the shared error codes", () => {
  for (const { seed, parts, code } of vectors.errors) {
    assertThrowsCode(() => deriveSeed(seed, ...errorParts(parts)), code as ErrorCode);
  }
});

Deno.test("TAE1301 for every number that is not a safe integer", () => {
  for (const part of [1.5, NaN, Infinity, -Infinity, 2 ** 53, -(2 ** 53)]) {
    assertThrowsCode(() => deriveSeed(1, part), "TAE1301", String(part));
  }
});

Deno.test("TAE1302 for a lone low surrogate too, and a failed call leaves later calls intact", () => {
  assertThrowsCode(() => deriveSeed(1, "ok", "\udc00"), "TAE1302");
  assertEquals(deriveSeed(1, "game"), 124009399);
});
