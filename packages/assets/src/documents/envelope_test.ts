/**
 * The document envelope (M04 §3.1): `type` follows the camelCase rule (one dotted prefix for a
 * Game's formats), `formatVersion` is an integer >= 1; anything else is TAE7201 listing every
 * problem, with the file named.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, ToyArtError } from "@toyart/core";
import { readEnvelope } from "./envelope.ts";

Deno.test("readEnvelope accepts engine and Game types and returns the value", () => {
  const level = { type: "level", formatVersion: 2, id: "level.a", entities: [] };
  assertEquals(readEnvelope(level), level);
  assertEquals(readEnvelope({ type: "myGame.dialogue", formatVersion: 1 }).type, "myGame.dialogue");
});

Deno.test("readEnvelope: TAE7201 with every problem and the file", () => {
  const cases: [unknown, string[]][] = [
    [null, [""]],
    [[], [""]],
    ["level", [""]],
    [{}, ["type", "formatVersion"]],
    [{ type: "Level", formatVersion: 1 }, ["type"]],
    [{ type: "a.b.c", formatVersion: 1 }, ["type"]],
    [{ type: "level", formatVersion: 0 }, ["formatVersion"]],
    [{ type: "level", formatVersion: 1.5 }, ["formatVersion"]],
    [{ type: "level", formatVersion: "2" }, ["formatVersion"]],
  ];
  for (const [value, paths] of cases) {
    const error = assertThrows(
      () => readEnvelope(value, "content/levels/a.level.json"),
      ToyArtError,
    );
    assert(isToyArtError(error, "TAE7201"));
    assertEquals(error.problems.map((problem) => problem.path), paths, JSON.stringify(value));
    assert(error.message.includes("a.level.json"));
  }
});
